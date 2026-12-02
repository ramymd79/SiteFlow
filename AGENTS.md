# SiteFlow

Read DEVELOPMENT.md and MIGRATION.md before development or operations. The canonical working directory is E:/SiteFlow. Historical copies are recovery archives only. Preserve the current design and features during migration. Never stage private/, database files, credentials, runtime state, logs, or backups. Use a separate database for tests. Do not stop or recreate the existing tunnel to restart application code. Do not spawn sub-agents unless the user asks.

## Product principles

- Name: always `SiteFlow`, never transliterated.
- Not an ERP: no accounting, HR, payroll, inventory, or native apps unless a completed stage and a decision gate prove the need.
- Loop: BUILD → TEST → REVIEW → DECIDE → NEXT STEP.
- Approved slice: the full site-advance (petty-cash) cycle — capture → supervisor → finance → balances → deficits → export → audit → shared sync. Advances stay the center of messaging and primary navigation.
- Buyer: owner or accountant. Client certificates are not the first slice.
- Founder tour of BOQ / progress / variations / IPC / portal / WhatsApp-sim screens is allowed only under the group «باقي الصورة الكبيرة — للتجربة». It does not change product identity, authorize Meta WhatsApp automation, or compete as a construction ERP.
- WhatsApp is an optional capture layer. Keep original evidence. AI proposes; a human approves money movements. Multiple open advances per person are allowed.

## Shared instructions

- These instructions apply with any editor, terminal, or coding assistant. No editor-specific configuration is required.
- Keep the existing approved finance and site-advance workflows working; the ERP restriction above limits new product scope.
- Follow the recorded decisions in the numbered documents. Discuss major feature expansion before implementation.
- For work inside the historical web prototype, also read web/AGENTS.md and its framework guidance.
