# DataSync Pipeline

Pipeline ETL (Extract, Transform, Load) automatisé pour synchroniser des données depuis plusieurs sources (APIs REST, web scraping) vers MongoDB. Orchestré via GitHub Actions.

## Architecture

```
src/
├── extractors/          # Extraction de données (E)
│   ├── base.extractor   # Classe abstraite avec retry & rate limiting
│   ├── api.extractor    # REST API (fetch natif)
│   ├── scraper.extractor# Web scraping (Puppeteer)
│   └── rss.extractor    # Flux RSS/Atom
│
├── transformers/        # Transformation de données (T)
│   ├── base.transformer # Classe abstraite
│   ├── cleaner          # Nettoyage (trim, dedup, nulls)
│   ├── normalizer       # Normalisation (dates, nombres, unités)
│   └── validator        # Validation de schéma (Joi)
│
├── loaders/             # Chargement en base (L)
│   ├── base.loader      # Classe abstraite
│   ├── mongodb.loader   # MongoDB (bulk upsert)
│   └── json.loader      # Fallback fichier JSON
│
├── pipeline.js          # Orchestrateur ETL
├── scheduler.js         # Planification cron locale
├── config.js            # Configuration centralisée
└── logger.js            # Logging structuré (Winston)
```

## Pipelines

### 1. GitHub Trending (Puppeteer)
Scrape les repos tendance sur GitHub : nom, description, langage, stars, forks.

### 2. HackerNews Top Stories (API REST)
Récupère les 30 top stories depuis l'API HN avec titre, URL, score, auteur.

### 3. Weather Multi-Cities (API REST)
Météo en temps réel pour Paris, London, New York, Alger, Lisbonne via OpenWeatherMap.

## Installation

```bash
# Cloner le repo
git clone git@github.com:AnisMERABTENE/datasync-pipeline.git
cd datasync-pipeline

# Installer les dépendances
npm install

# Configurer les variables d'environnement
cp .env.example .env
# Éditer .env avec vos clés API
```

## Configuration

Copier `.env.example` vers `.env` et renseigner :

| Variable | Description | Requis |
|----------|-------------|--------|
| `MONGODB_URI` | URI de connexion MongoDB Atlas | Non (fallback JSON) |
| `MONGODB_DATABASE` | Nom de la base | Non (défaut: `datasync`) |
| `OPENWEATHER_API_KEY` | Clé API OpenWeatherMap (gratuit) | Pour le pipeline météo |
| `DEFAULT_LOADER` | `mongodb` ou `json` | Non (défaut: `json`) |
| `LOG_LEVEL` | `debug`, `info`, `warn`, `error` | Non (défaut: `info`) |

## Utilisation

### Lancer un pipeline manuellement

```bash
# HackerNews (fonctionne sans MongoDB ni clé API)
node src/pipeline.js --pipeline pipelines/hackernews-top.yml

# GitHub Trending (nécessite Puppeteer/Chrome)
node src/pipeline.js --pipeline pipelines/github-trending.yml

# Météo (nécessite OPENWEATHER_API_KEY)
node src/pipeline.js --pipeline pipelines/weather-cities.yml
```

### Lancer le scheduler local

```bash
# Lance tous les pipelines selon leur planning cron
node src/scheduler.js
```

### Lancer les tests

```bash
npm test
```

## Design Patterns

| Pattern | Utilisation |
|---------|-------------|
| **Template Method** | Classes abstraites Base* définissent le squelette |
| **Strategy** | Extractors/Transformers/Loaders interchangeables |
| **Pipeline** | Chaînage séquentiel Extract → Transform → Load |
| **Factory** | Résolution dynamique des composants depuis le YAML |
| **Builder** | Construction de pipelines depuis les fichiers YAML |

## Sécurité

- **Validation des URLs** : seuls `http://` et `https://` sont autorisés (anti-SSRF)
- **Sanitization MongoDB** : suppression des clés `$` pour bloquer l'injection d'opérateurs
- **Variables d'environnement** : aucun secret en dur, tout dans `.env`
- **Validation Joi** : schémas stricts pour chaque type de données
- **Timeouts** : toutes les requêtes réseau ont un timeout configurable
- **Rate limiting** : délai entre les requêtes pour respecter les limites API
- **Isolation des erreurs** : un pipeline en échec ne bloque pas les autres

## CI/CD

Le workflow GitHub Actions (`.github/workflows/sync.yml`) :
- Exécute tous les pipelines toutes les 6 heures
- Peut être déclenché manuellement depuis l'onglet Actions
- Sauvegarde les résultats JSON en artifacts (7 jours)
- Lance les tests unitaires sur chaque push

## Stack technique

- **Node.js 20+** (ES Modules)
- **Puppeteer** — web scraping headless
- **MongoDB** (driver natif) — stockage persistent
- **Joi** — validation de schémas
- **Winston** — logging structuré
- **node-cron** — planification locale
- **YAML** — configuration déclarative des pipelines
- **GitHub Actions** — automatisation CI/CD
