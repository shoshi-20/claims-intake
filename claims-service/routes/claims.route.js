import {Router} from 'express';
import {
  getClaims,
  getStats,
  createClaim,
  getClaimById,
  updateStatus,
  getUploadUrl,
  getDocumentUrl,
  checkDescription,
} from '../controllers/claims.controller.js';
import {requireRole} from '../middleware/authorize.js';
import {Roles} from '../enums.js';

const router = Router();

// Every claims route needs one of the two known roles: a token with a missing or unknown role
// gets 403 here, before any handler can mistake it for a claimant. Routes that only one role
// may use add their own requireRole. Read routes are open to both roles; the handlers limit
// claimants to their own claims.
router.use(requireRole(Roles.Claimant, Roles.Adjuster));

router.get('/', getClaims);
router.post('/', requireRole(Roles.Claimant), createClaim);
router.post('/upload-url', requireRole(Roles.Claimant), getUploadUrl);
router.post('/check-description', requireRole(Roles.Claimant), checkDescription);
router.get('/stats', getStats);
router.get('/:id', getClaimById);
router.get('/:id/document-url', getDocumentUrl);
router.patch('/:id/status', requireRole(Roles.Adjuster), updateStatus);

export default router;
