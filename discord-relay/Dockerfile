FROM node:24-slim
WORKDIR /app
COPY server.cjs presence.cjs ./
ENV PORT=8080
USER node
CMD ["node", "server.cjs"]
