# Release & Push Checklist

Before every `git push` to publish updates to `ilyagorb.github.io`:

1. **Update the "Last updated" date** at the bottom of `index.html` (`.cv-updated`):
   ```html
   <p class="cv-updated mono">Last updated <time datetime="YYYY-MM-DD">D Month YYYY</time></p>
   ```
2. **Quick syntax check** on edited JS modules:
   ```powershell
   Get-ChildItem js/*.js | ForEach-Object { node --check $_.FullName }
   ```
3. **Preview locally** with `node tools/serve.mjs 4173` and verify zero console errors before pushing.
