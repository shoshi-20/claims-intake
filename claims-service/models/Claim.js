import mongoose from 'mongoose';
import {ClaimType, ClaimStatus, riskLevels, suggestedActions} from '../enums.js';

// One entry per status change: an audit trail of who moved the claim, and when.
const StatusChange = new mongoose.Schema(
  {
    from: {type: String, enum: Object.values(ClaimStatus), required: true},
    to: {type: String, enum: Object.values(ClaimStatus), required: true},
    by: {type: String, required: true}, // the adjuster's employee id
    at: {type: Date, required: true},
  },
  {_id: false},
);

const Claim = new mongoose.Schema({
  // The owning customer's id, always taken from the token (never from the request body).
  userId: {type: String, required: true},
  claimantName: String,
  policyNumber: String,
  claimType: {type: String, enum: Object.values(ClaimType)},
  incidentDate: Date,
  description: String,
  documentKey: String,
  aiAssessment: {
    riskLevel: {type: String, enum: Object.values(riskLevels)},
    riskFactors: {type: [String], default: []},
    completenessScore: Number,
    suggestedAction: {type: String, enum: Object.values(suggestedActions)},
    summary: String,
    analyzedAt: Date,
  },
  status: {type: String, default: ClaimStatus.Pending, enum: Object.values(ClaimStatus)},
  statusHistory: {type: [StatusChange], default: []},
  createdAt: {type: Date, default: Date.now},
});

// Serves the claimant list: one customer's claims, newest first.
Claim.index({userId: 1, createdAt: -1, _id: -1});
// Serves the adjuster list: every claim, newest first.
Claim.index({createdAt: -1, _id: -1});

export const ClaimModel = mongoose.model('Claim', Claim);
