const mongoose = require("mongoose");
// New Ark client portal: one settings record, job tickets, payment notices.
const S = (o) => new mongoose.Schema(o, { timestamps: { createdAt: "created_at", updatedAt: "updated_at" } });
const str = { type: String, default: "" };
const model = (n, s, c) => mongoose.models[n] || mongoose.model(n, s, c);

const Settings = model("NewArkSettings", S({
  _id: { type: String, default: "newark" },
  business_name: str, owner_name: str, owner_email: str, owner_cell: str, business_phone: str,
  payout_method: str, zelle_handle: str, cashapp_tag: str, stripe_link: str,
  ai_enabled: { type: Boolean, default: true }, alert_sms: { type: Boolean, default: true },
  pin_hash: str, billing: { type: mongoose.Schema.Types.Mixed, default: {} },
}), "newark_settings");

const Lead = model("NewArkLead", S({
  ticket: { type: String, unique: true }, name: str, phone: str, email: str, address: str, service: str, urgency: str,
  preferred_date: str, details: str, summary: str, source: str, status: { type: String, default: "new" },
  conversation_id: { type: String, index: { unique: true, partialFilterExpression: { conversation_id: { $type: "string" } } } },
}), "newark_leads");

const Payment = model("NewArkPayment", S({
  receipt: { type: String, unique: true }, customer_name: str, customer_phone: str, amount: Number, method: str,
  invoice_ref: str, status: { type: String, default: "pending" },
}), "newark_payments");

module.exports = { Settings, Lead, Payment };
