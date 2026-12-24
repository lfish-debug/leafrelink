# Security policy

Report suspected vulnerabilities privately through **Security → Report a vulnerability** on the repository. If the form is unavailable, request a private reporting channel in a public issue using only a short, non-sensitive description.

Give the affected revision, browser and operating system, the steps to reproduce, and the observed impact. Use a synthetic EPUB or JSON file and redact personal paths, notes, tokens and book contents. Keep exploit details and private files out of public issues and pull requests.

LeafRelink processes untrusted EPUB and JSON inputs locally. Relevant reports include unexpected network requests, persistent storage of book contents, script execution from imported text, and resource exhaustion during parsing or export.

The current development branch is the target for security fixes. We will coordinate disclosure with the reporter once a fix is available.
