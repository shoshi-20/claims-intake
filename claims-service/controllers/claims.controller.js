import {ClaimModel} from '../models/Claim.js';
import {ClaimStatus, Roles} from '../enums.js';
import {assessClaim, checkDescriptionCompleteness} from '../services/ai.service.js';
import {isLegalTransition} from '../services/claimStatus.js';
import {claimViewFor} from '../services/claimView.js';
import {createDownloadUrl, createUploadUrl} from '../services/storage.service.js';
import {
  checkDescriptionSchema,
  createClaimSchema,
  firstIssueMessage,
  isOwnDocumentKey,
  isValidObjectId,
  listQuerySchema,
  updateStatusSchema,
  uploadUrlSchema,
} from '../validation/claims.schemas.js';

// Handlers below need no try/catch: Express 5 passes a rejected promise to the app's error
// handler, which logs it and answers 500 {error: 'Server error'} without leaking details.

const CLAIM_NOT_FOUND = {error: 'Claim not found'};

// The ownership rule in one place: adjusters see every claim, anyone else only their own.
const visibleTo = (user) => (user.role === Roles.Adjuster ? {} : {userId: user.id});

// A claim the caller may see, or null. A claim that exists but belongs to someone else is also
// null, so the caller answers 404 and never reveals that the id exists.
const findVisibleClaim = (id, user) => (isValidObjectId(id) ? ClaimModel.findOne({_id: id, ...visibleTo(user)}) : null);

const getClaims = async (req, res) => {
  const parsed = listQuerySchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({error: firstIssueMessage(parsed.error)});

  const {status, riskLevel, page, pageSize} = parsed.data;
  // Filtering would reveal the risk level even though the response leaves it out.
  if (riskLevel && req.user.role !== Roles.Adjuster) {
    return res.status(403).json({error: 'Only adjusters can filter by riskLevel'});
  }

  const filter = visibleTo(req.user);
  if (status) filter.status = status;
  if (riskLevel) filter['aiAssessment.riskLevel'] = riskLevel;

  const [items, total] = await Promise.all([
    ClaimModel.find(filter)
      .sort({createdAt: -1, _id: -1})
      .skip((page - 1) * pageSize)
      .limit(pageSize),
    ClaimModel.countDocuments(filter),
  ]);
  res.json({items: items.map((claim) => claimViewFor(req.user, claim)), total, page, pageSize});
};

const getStats = async (req, res) => {
  const visible = visibleTo(req.user);
  const [total, approved, pending] = await Promise.all(
    [visible, {...visible, status: ClaimStatus.Approved}, {...visible, status: ClaimStatus.Pending}].map((filter) =>
      ClaimModel.countDocuments(filter),
    ),
  );
  res.json({total, approved, pending});
};

const createClaim = async (req, res) => {
  // Validate everything before the AI call: a bad request must not cost an OpenAI request.
  const parsed = createClaimSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({error: firstIssueMessage(parsed.error)});

  const {documentKey, ...fields} = parsed.data;
  if (documentKey !== undefined && !isOwnDocumentKey(documentKey, req.user.id)) {
    return res.status(400).json({error: 'documentKey must be a file you uploaded'});
  }

  const claim = new ClaimModel({...fields, documentKey, userId: req.user.id});
  const aiAssessmentResult = await assessClaim({
    claimType: fields.claimType,
    incidentDate: fields.incidentDate.toISOString(),
    description: fields.description,
  });
  if (aiAssessmentResult.ok) {
    claim.aiAssessment = aiAssessmentResult.data;
  } else {
    console.warn(`AI assessment unavailable: ${aiAssessmentResult.error.message}`);
  }

  await claim.save();
  res.status(201).json(claimViewFor(req.user, claim));
};

const checkDescription = async (req, res) => {
  // Validated before the AI call, with the same rules as createClaim.
  const parsed = checkDescriptionSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({error: firstIssueMessage(parsed.error)});

  const {description, claimType, incidentDate} = parsed.data;
  const hintsResult = await checkDescriptionCompleteness(description, claimType, incidentDate?.toISOString());
  if (hintsResult.ok) {
    return res.json({...hintsResult.data, aiAvailable: true});
  }

  return res.json({
    completeness: 0,
    missing: [],
    suggestions: ['AI hints are temporarily unavailable. You can still submit your claim.'],
    isReadyToSubmit: false,
    aiAvailable: false,
    message: hintsResult.error.message,
  });
};

const getClaimById = async (req, res) => {
  const claim = await findVisibleClaim(req.params.id, req.user);
  if (!claim) return res.status(404).json(CLAIM_NOT_FOUND);
  res.json(claimViewFor(req.user, claim));
};

const updateStatus = async (req, res) => {
  const parsed = updateStatusSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({error: firstIssueMessage(parsed.error)});
  const {status: to} = parsed.data;

  const claim = await findVisibleClaim(req.params.id, req.user);
  if (!claim) return res.status(404).json(CLAIM_NOT_FOUND);

  const from = claim.status;
  if (!isLegalTransition(from, to)) {
    return res.status(409).json({error: `Cannot change status from ${from} to ${to}`});
  }

  // One atomic write that changes the status and appends the history entry, and only if the
  // status is still the one checked above. If another adjuster changed it in the meantime,
  // nothing is written and this caller gets 409 instead of silently overwriting that decision.
  const updated = await ClaimModel.findOneAndUpdate(
    {_id: claim._id, status: from},
    {$set: {status: to}, $push: {statusHistory: {from, to, by: req.user.id, at: new Date()}}},
    {returnDocument: 'after', runValidators: true},
  );
  if (!updated) {
    return res.status(409).json({error: 'The claim was changed by someone else; reload it and try again'});
  }
  res.json(updated);
};

const getUploadUrl = async (req, res) => {
  // The type is checked before anything is signed; the key is built here, never taken from the client.
  const parsed = uploadUrlSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({error: firstIssueMessage(parsed.error)});

  const {fileName, fileType} = parsed.data;
  res.json(await createUploadUrl({userId: req.user.id, fileName, fileType}));
};

// A five-minute link to the claim's document, for the owner or an adjuster.
const getDocumentUrl = async (req, res) => {
  const claim = await findVisibleClaim(req.params.id, req.user);
  if (!claim) return res.status(404).json(CLAIM_NOT_FOUND);
  if (!claim.documentKey) return res.status(404).json({error: 'This claim has no document'});

  res.json({url: await createDownloadUrl(claim.documentKey)});
};

export {getClaims, getStats, createClaim, getClaimById, updateStatus, getUploadUrl, getDocumentUrl, checkDescription};
