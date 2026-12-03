FROM node:20-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive
# Keep browsers in a predictable location; configGenerator.js looks for /ms-playwright too.
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
ENV HOST=0.0.0.0

WORKDIR /app

COPY package*.json ./
# devDependencies are required at runtime: the server shells out to the Playwright CLI
# (@playwright/test) for every execution, so `--omit=dev` removed the test runner.
RUN npm ci

# Playwright's own Chromium plus the system libraries it needs.
RUN npx playwright install --with-deps chromium

COPY . .

RUN addgroup --system app \
    && adduser --system --ingroup app app \
    && mkdir -p /app/data /app/reports /app/screenshots /app/test-results /app/.temp-results \
    && chown -R app:app /app \
    && chmod -R a+rx /ms-playwright

USER app

EXPOSE 3000
ENV PORT=3000
VOLUME ["/app/data", "/app/reports", "/app/screenshots"]
CMD ["node", "server/index.js"]
