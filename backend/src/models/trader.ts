import mongoose, { Schema } from "mongoose";

const derivConnectionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    accessTokenEnc: { type: String, required: true },
    refreshTokenEnc: { type: String, default: null },
    scope: { type: String, default: "" },
    expiresAt: { type: Date, required: true },
    connectedAt: { type: Date, default: Date.now }
  },
  { timestamps: true, collection: "deriv_connections" }
);

export const DerivConnection = mongoose.models.DerivConnection || mongoose.model("DerivConnection", derivConnectionSchema);

const derivOAuthStateSchema = new Schema(
  {
    state: { type: String, required: true, unique: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    verifier: { type: String, required: true },
    createdAt: { type: Date, default: Date.now, expires: 600 }
  },
  { collection: "deriv_oauth_states" }
);

export const DerivOAuthState = mongoose.models.DerivOAuthState || mongoose.model("DerivOAuthState", derivOAuthStateSchema);
