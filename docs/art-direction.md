# Codex Status visual guide / 页面规范

Design for Magpie's sidebar pane at 320–1440 CSS pixels. Keep the main action, the next subscription date and the first account in view at a height of 540 px. Use system fonts, Segoe UI and Microsoft YaHei UI, a 24 px title, 14 px account names, 12–13 px details and tabular numerals.

Use ink #192827 on paper #f7f9f9, teal #006c60 for available quota and the primary action, amber #975600 for seven-day warnings, red #b33536 for errors and a slate #586968 for secondary text. In dark mode change all foreground, surface, track and border tokens together. No remote assets, analytics, marketing header or decorative illustrations.

```
Codex subscriptions                        Refresh    Sign in
All   Needs attention   Next 7 days             Sort by expiry
Account + plan        Remaining allowances       Plan end ↕
a•••@e•••    Plus     5 h ━━━   65%              Jul 12, 14:30
                      7 d ━     21%              4 days left
```

Lead with the comparison table. A separate series of summary cards would repeat the filter counts and push account dates below the fold. Keep each meter aligned with its label and its percentage. Preserve a textual state alongside every color. Under 640 px stack the allowance below the identity and date. Include a visible keyboard focus indicator and a minimum 34 px action height. Verify filters, dark mode, empty/error states and a narrow viewport against screenshots with synthetic data only.
