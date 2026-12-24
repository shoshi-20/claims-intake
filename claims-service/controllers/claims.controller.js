import {S3Client, PutObjectCommand} from '@aws-sdk/client-s3';
import {getSignedUrl} from '@aws-sdk/s3-request-presigner';
import {ClaimModel} from '../models/Claim.js';
import {Roles} from '../enums.js';
import {assessClaim, checkDescriptionCompleteness} from '../services/ai.service.js';
import {isLegalTransition} from '../services/claimStatus.js';
import {
  createClaimSchema,
  firstIssueMessage,
  isOwnDocumentKey,
  isValidObjectId,
  listQuerySchema,
  updateStatusSchema,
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

  const {status, riskLevel, limit} = parsed.data;
  const filter = visibleTo(req.user);
  if (status) filter.status = status;
  if (riskLevel) filter['aiAssessment.riskLevel'] = riskLevel;

  const claims = await ClaimModel.find(filter).sort({createdAt: -1}).limit(limit);
  res.json(claims);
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
  res.status(201).json({
    ...claim.toObject(),
    aiMessage: aiAssessmentResult.ok ? undefined : aiAssessmentResult.error.message,
  });
};

const checkDescription = async (req, res) => {
  try {
    const {description, claimType, incidentDate} = req.body;
    if (!description || !claimType) {
      return res.status(400).json({error: 'description and claimType are required'});
    }

    const hintsResult = await checkDescriptionCompleteness(description, claimType, incidentDate);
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
  } catch (err) {
    res.status(500).json({error: `Server error: ${err.message}`});
  }
};

const getClaimById = async (req, res) => {
  const claim = await findVisibleClaim(req.params.id, req.user);
  if (!claim) return res.status(404).json(CLAIM_NOT_FOUND);
  res.json(claim);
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
  try {
    const {fileName, fileType} = req.body;
    if (!fileName || !fileType) {
      return res.status(400).json({error: 'fileName and fileType are required'});
    }

    const s3 = new S3Client({
      region: process.env.AWS_REGION,
    });
    // const key = `claims/${req.user.id}/${Date.now()}-${fileName}`;
    // const key = `${process.env.AWS_BUCKET_NAME}/${fileName}`;
    const key = fileName;

    const command = new PutObjectCommand({
      Bucket: process.env.AWS_BUCKET_NAME,
      Key: key,
      ContentType: fileType,
    });

    const uploadUrl = await getSignedUrl(s3, command, {expiresIn: 3600});
    res.json({uploadUrl: uploadUrl, key: key});
  } catch (err) {
    res.status(500).json({error: `Server error: ${err.message}`});
  }
};

export {getClaims, createClaim, getClaimById, updateStatus, getUploadUrl, checkDescription};
