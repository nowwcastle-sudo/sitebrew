# Privacy Policy — Sitebrew

Last updated: 2026-12-27

**Sitebrew** is an open-source, local-first website builder and design studio. The Sitebrew maintainers do not operate a hosted builder or analytics backend for Sitebrew and do not collect, store, or sell user personal data or telemetry.

## 1. Local Project & Studio Data
- **Local Filesystem:** Project specifications, candidate intermediate representations, Studio feedback pins, and generated Next.js / static site outputs are stored in the local project directory chosen by you (`projectDir`).
- **Local Preview Server:** Sitebrew Studio binds strictly to loopback (`127.0.0.1`) on your machine so you can compare candidates and place revision pins locally.
- **User-Supplied Media & Custom Code:** Generated or user-supplied images placed in your project folder stay on your disk. Custom code (`L2`) edits remain confined to the staged project workspace until verified and promoted locally.

## 2. External Requests & Optional Deployments
- **Zero-Key Preview Mode:** Sitebrew works without accounts or API keys to generate and preview three candidates, using clean typography, reactive SVG graphics, or empty media placeholders when genuine photos are not provided.
- **Reference URL Inspection (When Requested):** Only when you explicitly supply a reference URL for design inspiration does Sitebrew fetch that public URL over SSRF-checked HTTP/HTTPS requests.
- **Explicit Deploy Approval:** Sitebrew never deploys files, creates live previews, or transmits compiled artifacts to any external hosting target unless you explicitly confirm the target name, visibility scope, and compiled artifact hash.

- **Contact Forms on Published Sites:** If you connect a form service (for example Formspree, Web3Forms or your own endpoint), your published site sends what visitors type to that service. That service's privacy terms apply, and you are responsible for telling your visitors.
- **Temporary Sharing:** If you choose instant sharing, `cloudflared` serves the preview through a public Cloudflare link while the session is open.

## 3. Claude Directory Plugin vs. Local CLI / MCP
- **Claude Directory Bundle:** The directory bundle under `plugins/sitebrew-directory/` contains documentation-only skills, metadata, license, and icon assets with zero embedded scripts, hooks, or credential collection.
- **Local Runtime (`sitebrew`):** Optional environment variables (such as media generation keys or hosting credentials configured outside this plugin) stay local to your terminal environment and are used only for the specific local tool invocation you initiate.

## 4. Contact
For privacy questions or security reports, please open an issue at:
https://github.com/nowwcastle-sudo/sitebrew/issues
