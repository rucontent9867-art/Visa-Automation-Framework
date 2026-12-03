# HTML Report Generator - Implementation Plan

> **Status: complete** — all five steps shipped. Current script and report work is tracked in
> `SCRIPT_GENERATOR_GUIDE.md` §8–§10 and the session report itself; this file is kept as the
> original plan.

## Steps

- [x] 1. Create `server/services/htmlReportGenerator.js` - New HTML report generator
- [x] 2. Update `server/routes/api.js` - Change to use HTML report generator
- [x] 3. Update `web/app.js` - Change UI text references from "Excel" to "HTML"
- [x] 4. Update `web/index.html` - Update UI text mentioning Excel
- [x] 5. Test the implementation
