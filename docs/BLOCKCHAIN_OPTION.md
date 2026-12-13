# Optional integrity anchoring — post-core
Implement only after M6 passes and owner selects a budget/network. Core runs without blockchain.
Do not place evidence text, images, identity, timestamps exposing observers or raw sensitive-data hashes
on a public ledger. Plain hashes of predictable private values can leak through guessing.

Design: prepare a canonical manifest of eligible revision hashes and review event IDs; compute a salted
batch commitment or Merkle root locally; retain salt/proofs privately; sign checkpoint with managed key;
anchor only opaque commitment and schema version. Obtain privacy review for the chosen scheme.
Use an adapter so a local append-only checkpoint simulator can demonstrate verification without tokens.
Blockchain job states: pending, submitted, confirmed, failed, superseded; never block evidence review.

Checks: altered manifest fails verification; original manifest verifies; retry produces one anchor intent;
failed transaction cannot claim anchored; confirmations and chain reorganisation policy documented.
Evidence corrections create new commitments. Deleted data is purged off-chain; existing commitments
cannot be erased, which requires disclosure and policy before real-data use.

Limitations: anchoring establishes consistency with a committed record, not truth, source authenticity,
complete collection or independence. One operator controlling all nodes offers limited independent trust.
Do not introduce cryptocurrency, wallets for voters or a token business model into this product.
