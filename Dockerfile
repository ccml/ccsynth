# Image du synthé : build Angular, puis service des fichiers statiques par Nginx.
# Publiée comme les autres images du serveur : docker buildx build --push,
# pour linux/amd64 et linux/arm64 (voir README).

# $BUILDPLATFORM : le build tourne une seule fois, en natif sur le Mac. Son
# résultat (HTML/JS/CSS) ne dépend pas de la plateforme cible ; sans cela,
# npm ci, les tests et esbuild passeraient sous émulation QEMU pour amd64.
FROM --platform=$BUILDPLATFORM node:26-alpine3.24 AS builder

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Les tests unitaires font échouer l'image s'ils ne passent pas.
RUN npm test -- --watch=false && npm run build
# Nginx tourne en non privilégié : un fichier lisible du seul propriétaire
# (un 600 venu du poste de travail) y donnerait un 403.
RUN chmod -R a+rX dist/ccsynth/browser

# Variante non privilégiée de l'image officielle : écoute sur 8080.
# nginx-proxy-manager relaie vers ccsynth:8080 sur apps-network.
FROM nginxinc/nginx-unprivileged:1.29-alpine AS runner

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist/ccsynth/browser/ /usr/share/nginx/html/

EXPOSE 8080
