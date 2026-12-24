import mongoose from 'mongoose';
import {ClaimType, ClaimStatus, riskLevels, suggestedActions} from '../enums.js';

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
  createdAt: {type: Date, default: Date.now},
});

// Serves the claimant list: one customer's claims, newest first.
Claim.index({userId: 1, createdAt: -1});

export const ClaimModel = mongoose.model('Claim', Claim);
