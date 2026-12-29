# Apify's slim Node.js 22 base image (no browsers: this Actor only calls the Crossly REST API).
FROM apify/actor-node:22

# Install only production dependencies first so this layer is cached between source changes.
COPY package*.json ./
RUN npm --quiet set progress=false \
    && npm install --omit=dev --omit=optional --no-audit --no-fund \
    && echo "Installed NPM packages:" \
    && (npm list --omit=dev --all || true) \
    && echo "Node.js version:" \
    && node --version \
    && echo "NPM version:" \
    && npm --version

COPY . ./

CMD npm start --silent
