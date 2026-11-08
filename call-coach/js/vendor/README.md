`anthropic-sdk.mjs` is the official `@anthropic-ai/sdk` v1.3.0 (MIT license, notices at end of file),
bundled for the browser so the app has no CDN dependency. To rebuild:

    npm i @anthropic-ai/sdk@1.3.0 esbuild
    echo 'export { default } from "@anthropic-ai/sdk";' > entry.mjs
    npx esbuild entry.mjs --bundle --format=esm --platform=browser --minify --legal-comments=eof --outfile=anthropic-sdk.mjs
