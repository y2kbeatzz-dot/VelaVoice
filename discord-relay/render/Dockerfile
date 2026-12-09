FROM node:24-slim
WORKDIR /app
COPY presence.cjs ./presence.cjs
COPY render/bridge.cjs ./bridge.cjs
USER node
CMD ["node","bridge.cjs"]
