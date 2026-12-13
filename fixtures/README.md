# Synthetic fixtures
Everything in this directory is fictional and contains no real electoral reports or personal data.
scenario.json: 40 expected opening observations; PU-001 through PU-028 have one confirmed opening report
at 08:30 WAT. PU-029 through PU-040 have no reports. Result: 28/40 covered, 12 missing. Universal on-time
statement is insufficient. Actual production IDs are UUIDs; seed importer maps fixture IDs.
evaluation_cases.json: separate small smoke cases with gold expectations. Never load gold labels into
inference. Expand and independently label before reporting model quality. No fixtures establish real-world truth.
