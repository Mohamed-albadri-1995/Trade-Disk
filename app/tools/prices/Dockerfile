# The nightly program of the private project (worker.mjs). It needs no packages, only Node and these files.
FROM node:22-slim
WORKDIR /app
COPY app/core ./core
COPY app/tools/prices ./tools/prices
USER node
CMD ["node", "tools/prices/worker.mjs"]
