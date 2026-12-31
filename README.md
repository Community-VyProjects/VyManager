# VyManager

> **Multi-tenant network management platform** to configure, deploy, and monitor VyOS instances across multiple sites.

[![Discord](https://img.shields.io/badge/Discord-Join%20Community-5865F2?style=flat-square&logo=discord)](https://discord.gg/k9SSkK7wPQ)
[![Docs](https://img.shields.io/badge/Docs-VyProjects-0078D4?style=flat-square&logo=gitbook)](https://docs.vyprojects.org/)
[![GitHub stars](https://img.shields.io/github/stars/Community-VyProjects/VyManager?style=flat-square)](https://github.com/Community-VyProjects/VyManager/stargazers)
[![Container Registry](https://img.shields.io/badge/ghcr.io-vymanager-2496ed?style=flat-square&logo=docker)](https://github.com/Community-VyProjects/VyManager/pkgs/container/vymanager-backend)

[Quick Start](#-quick-start) · [Documentation](https://docs.vyprojects.org/) · [Discord](https://discord.gg/k9SSkK7wPQ) · [Troubleshooting](https://docs.vyprojects.org/operations/troubleshooting)

Give us a ⭐ star to support us❤️

<img width="3795" height="1846" alt="image" src="https://github.com/user-attachments/assets/bbe05811-f068-40a3-bca4-689c26a78036" />

---

## 📖 Table of Contents

- [About VyManager](#-about-vymanager)
- [Features](#-features)
- [Screenshots](#%EF%B8%8F-screenshots)
- [Quick Start](#-quick-start)
- [Prerequisites](#-prerequisites)
- [Installation](#-installation)
  - [Automated Script (Linux)](#automated-script-linux)
  - [On-box (VyOS appliance)](#on-box-vyos-appliance)
  - [Docker Setup](#docker-setup)
- [Configuration](#%EF%B8%8F-configuration)
- [Post‑Installation Setup Wizard](#-postinstallation-setup-wizard)
- [Managing Your Deployment](#%EF%B8%8F-managing-your-deployment)
- [Managing Multiple VyOS Instances](#%EF%B8%8F-managing-multiple-vyos-instances)
- [Version‑Aware Architecture](#-versionaware-architecture)
- [Tech Stack](#-tech-stack)
- [Development / Manual Setup](#%E2%80%8D-development--manual-setup)
- [Security Considerations](#-security-considerations)
- [AI Integration with VyMCP](#-ai-integration-with-vymcp)
- [Troubleshooting](#-troubleshooting)
- [Contributing](#-contributing)
- [License](#-license)
- [Support](#-support)

---

## 🚀 About VyManager

VyManager is an open‑source, enterprise‑grade control plane for **VyOS** routers. It provides a modern web interface to manage **multiple instances** across different sites, with role‑based access control, live dashboards, and configuration deployment – all from a single pane of glass.

- **Multi‑site** – organise routers into logical sites (e.g., datacenters, branch offices).
- **Version‑aware** – supports VyOS 1.4, 1.5, and rolling releases.
- **Secure** – API‑key authentication, encrypted SSH credentials, and fine‑grained permissions.
- **Extensible** – built with Next.js, FastAPI, and PostgreSQL.

---

## ✨ Features

- **Centralised Management** – add, remove, and configure VyOS instances from one UI.
- **Live Dashboards** – real‑time interface counters, system info, network graphs, and WireGuard peers via GraphQL.
- **Role‑Based Access Control** – ADMIN, OPERATOR, VIEWER per site or instance.
- **Multi‑Version Support** – automatically adapts features based on the connected VyOS version.
- **Docker‑First Deployment** – runs anywhere with Docker Compose.
- **Light, Dark & Custom Themes** – choose what suits you.

---

## 🖼️ Screenshots

*User Interface supports Light, Dark and Custom themes.*  
<img width="3799" height="1849" alt="Screenshot 1" src="https://github.com/user-attachments/assets/898081db-678f-4645-909d-f147baed23e7" />
<img width="3790" height="624" alt="Screenshot 2" src="https://github.com/user-attachments/assets/2bf95cc6-4ca8-4694-9822-d97bb90db1b8" />
<img width="3799" height="1335" alt="Screenshot 3" src="https://github.com/user-attachments/assets/74ccf55e-2839-492f-ad0e-4e9db2df5774" />

---

## ⚡ Quick Start

The fastest way to get VyManager running is with our **automated install script** (Linux only) or the **manual Docker Compose** method.

> **Before you begin**, make sure your VyOS routers are API‑ready – see the [Prerequisites](#-prerequisites) section below.

- **Documentation**: [https://docs.vyprojects.org/](https://docs.vyprojects.org/)
- **Community**: [Discord](https://discord.gg/k9SSkK7wPQ)

---

## 📋 Prerequisites

Regardless of which installation method you choose, you must first prepare your VyOS routers.

### 1. Docker & Docker Compose (for Docker setup)

- If you use the **automated script**, it will install Docker and Docker Compose for you.
- If you prefer Docker setup, ensure Docker and Docker Compose (v2) are installed on your host.

### 2. Enable the VyOS REST API and GraphQL

On **each VyOS router** you want to manage, SSH in and run:

```bash
configure
set service https api keys id vymanager key YOUR_SECURE_API_KEY
set service https api rest
set service https api graphql
set service https api graphql authentication type key
commit
save
exit
```

> [!IMPORTANT]  
> - GraphQL is required for live dashboard data.  
> - The API key you set here will be used in VyManager when adding the instance.  
> - Keep this key secure – it grants full access to the router’s API.

Once these prerequisites are satisfied, proceed with your preferred installation method below.

---

## 📦 Installation

### Automated Script (Linux)

> [!IMPORTANT]  
> The install script supports **Ubuntu/Debian**, **Fedora**, **CentOS/RHEL**, **Arch Linux**, and **openSUSE**. It automatically installs Docker, Docker Compose, and pulls the VyManager stack.

Run the following command as **root** or a user with `sudo` privileges:

```bash
wget https://raw.githubusercontent.com/Community-VyProjects/VyManager/beta/install.sh && sudo bash install.sh --defaults
```

With `--defaults` the script uses its default ports and database user, generates the secrets, and takes `http://<host address>:3000` as the URL. It asks for the URL only when it cannot detect the host address. Leave the flag off to be asked for each value.

The script will:
- Check for Docker & Docker Compose, install them if missing.
- Create a `vymanager` directory with a pre‑populated `.env` and `docker-compose.yml`.
- Start all containers.
- Show you the access URL.

> [!NOTE]  
> Your VyOS routers must already have the REST API and GraphQL enabled (see [Prerequisites](#-prerequisites)). The script does not configure your routers – only VyManager itself.

### On-box (VyOS appliance)

Run VyManager on the router it manages. Save the script, read it, then run it as `vyos`. Do not pipe curl into vbash.

```bash
curl -fsSL https://raw.githubusercontent.com/Community-VyProjects/VyManager/beta/install-vyos.sh -o install-vyos.sh
less install-vyos.sh
vbash install-vyos.sh --defaults
```

With `--defaults` the script takes every value it detected or has a default for, prints the list of `set` commands, and asks yes or no before it commits. A value it cannot detect is still asked. Leave the flag off to be asked for each value.

On a router with nothing set up yet, it also sets up the internet port and a home network: see [A router with nothing set up](https://docs.vyprojects.org/getting-started/install-vyos#a-router-with-nothing-set-up).

Details (prompts, dest NAT, WAN warning): [On-box VyOS install](https://docs.vyprojects.org/getting-started/install-vyos).

<!--
> [!NOTE]  
> If you are on a system that does **not** support KVM (e.g., Docker Desktop on macOS/Windows), the script will warn you about macvlan limitations. See the [Troubleshooting](#-troubleshooting) section.
-->
---

### Docker Setup

#### Prerequisites (already covered above)

- Docker and Docker Compose (v2) installed.
- VyOS routers with the REST API and GraphQL enabled.

#### 1. Create the Project Directory

```bash
mkdir vymanager && cd vymanager
```

#### 2. Create `docker-compose.yml`

Copy the [docker-compose.yml](https://raw.githubusercontent.com/Community-VyProjects/VyManager/main/docker-compose.yml) from the repository, or use the snippet below:

```yaml
services:
  postgres:
    image: postgres:16-alpine
    container_name: vymanager-postgres
    environment:
      POSTGRES_USER: vymanager
      POSTGRES_PASSWORD: CHANGE_ME_POSTGRES_PASSWORD
      POSTGRES_DB: vymanager
    ports:
      - "5432:5432"
    volumes:
      - postgres_data:/var/lib/postgresql/data
    restart: unless-stopped
    networks:
      - vymanager-network
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U vymanager -d vymanager"]
      interval: 10s
      timeout: 5s
      retries: 5
      start_period: 10s

  migrate:
    image: ghcr.io/community-vyprojects/vymanager-frontend:beta
    container_name: vymanager-migrate
    entrypoint: ["sh", "-c", "npx prisma generate && npx prisma migrate deploy"]
    env_file:
      - .env
    restart: "no"
    networks:
      - vymanager-network
    depends_on:
      postgres:
        condition: service_healthy

  backend:
    image: ghcr.io/community-vyprojects/vymanager-backend:beta
    container_name: vymanager-backend
    ports:
      - "8000:8000"
    volumes:
      - ./certs:/usr/local/share/ca-certificates/custom:ro
    env_file:
      - .env
    restart: unless-stopped
    networks:
      - vymanager-network
    depends_on:
      postgres:
        condition: service_healthy
      migrate:
        condition: service_completed_successfully
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:8000/docs"]
      interval: 30s
      timeout: 10s
      retries: 3
      start_period: 40s

  frontend:
    image: ghcr.io/community-vyprojects/vymanager-frontend:beta
    container_name: vymanager-frontend
    ports:
      - "3000:3000"
    env_file:
      - .env
    depends_on:
      postgres:
        condition: service_healthy
      migrate:
        condition: service_completed_successfully
    restart: unless-stopped
    networks:
      - vymanager-network

networks:
  vymanager-network:
    driver: bridge

volumes:
  postgres_data:
    driver: local
```

#### 3. Create the `.env` File

Create a `.env` file in the same directory. **You must change the following values**:

| Variable | Description | Generate with |
|----------|-------------|---------------|
| `DATABASE_URL` | Holds the database password: use the same one in place of `CHANGE_ME_POSTGRES_PASSWORD` in `docker-compose.yml` | `openssl rand -hex 32` |
| `BETTER_AUTH_SECRET` | Session token secret (the backend and the frontend read the same value) | `openssl rand -base64 32` |
| `SSH_ENCRYPTION_KEY` | Encryption key for SSH private keys at rest | `openssl rand -hex 32` |
| `BETTER_AUTH_URL` / `NEXT_PUBLIC_APP_URL` | The URL users will use to access VyManager | e.g., `http://192.168.1.50:3000` |
| `TRUSTED_ORIGINS` | Comma‑separated list of all allowed origins | e.g., `http://192.168.1.50:3000,http://localhost:3000` |

Example `.env` (replace placeholders):

```env
# Shared
BETTER_AUTH_SECRET=Change-This-To-Something-Secret

# Backend
DATABASE_URL=postgresql://vymanager:CHANGE_ME_POSTGRES_PASSWORD@postgres:5432/vymanager
FRONTEND_URL=http://frontend:3000
SSH_ENCRYPTION_KEY=Change-This-To-A-Hex-String

# Frontend
NODE_ENV=production
VYMANAGER_ENV=production
BETTER_AUTH_URL=http://<YOUR_SERVER_IP>:3000
NEXT_PUBLIC_APP_URL=http://<YOUR_SERVER_IP>:3000
BACKEND_URL=http://backend:8000
TRUSTED_ORIGINS=http://<YOUR_SERVER_IP>:3000,http://localhost:3000
```

> [!WARNING]  
> Never commit the `.env` file to version control. Keep your secrets safe.

#### 4. Start VyManager

```bash
docker compose up -d
```

Wait a minute for all services to become healthy, then open your browser to `http://<YOUR_SERVER_IP>:3000`.

---

## ⚙️ Configuration

### Custom CA Certificates

If your VyOS routers use certificates signed by a private CA, you can add your CA certificates to the backend container:

1. Create a `certs` directory next to your `docker-compose.yml`:
   ```bash
   mkdir certs
   ```
2. Place your PEM‑encoded `.crt` files inside:
   ```bash
   cp /path/to/my-ca.crt ./certs/
   ```
3. Restart the backend:
   ```bash
   docker compose restart backend
   ```

> [!NOTE]  
> All `.crt` files in that directory will be automatically imported on startup. The backend runs as uid 1000, so the directory and the files must be readable by it (`chmod 755 certs && chmod 644 certs/*.crt`).

---

## 🧭 Post‑Installation Setup Wizard

On first visit, the onboarding wizard will guide you through:

1. **Create an admin account** – your first user.
2. **Create your first site** – e.g., "Headquarters".
3. **Add a VyOS instance** – provide the host, port, API key, and version.

After completing the wizard, you’ll be logged in and redirected to the dashboard.

---

## 🛠️ Managing Your Deployment

### Updating VyManager

Run the update from the directory containing your `docker-compose.yml` file. For installations created by the automated script, this is `/opt/vymanager`:

```bash
cd /opt/vymanager
docker compose pull && docker compose build --no-cache && docker compose up -d --force-recreate
```

This pulls the latest images, rebuilds the local services without using cached layers, and recreates the containers. Your PostgreSQL data remains in the `postgres_data` volume. If you created the deployment manually, run the same command from your project directory instead.

### Common Docker Commands

```bash
# View logs
docker compose logs -f

# Stop all services
docker compose down

# Restart
docker compose restart

# Pull latest images and restart services
docker compose pull
docker compose up -d

# Remove everything (including database volume)
docker compose down -v
```

---

## 🗂️ Managing Multiple VyOS Instances

### Adding More Sites

1. Navigate to **Site Manager** (click VyOS logo in sidebar)
2. Click **"Add Site"** button
3. Enter site name and description
4. Click **"Create Site"**

### Adding Instances to a Site

1. In **Site Manager**, select a site from the list
2. Click **"Add Instance"** button
3. Fill in instance details:
   - **Name**: Friendly name for this router
   - **Description**: Optional notes
   - **Host**: IP address or hostname
   - **Port**: HTTPS port (default 443)
   - **API Key**: The key from VyOS configuration
   - **Version**: Select 1.4 or 1.5
   - **Protocol**: HTTPS (recommended) or HTTP
4. Click **"Complete Setup"**

### Connecting to an Instance

1. Navigate to **Site Manager**
2. Select a site
3. Click **"Connect"** on any instance card
4. VyManager will test the connection, verify API credentials, and redirect you to the dashboard
5. You can now manage that VyOS router!

### Switching Between Instances

- Click **"Disconnect Instance"** in the sidebar
- You'll return to **Site Manager**
- Connect to a different instance

---

## 🧩 Version‑Aware Architecture

VyManager supports multiple VyOS versions (1.4, 1.5+) using a version‑aware backend architecture.

### How It Works

The backend uses a three‑layer architecture:

```
Routers (API Endpoints)
    ↓
Builders (Batch Operations)
    ↓
Mappers (Version‑Specific Commands)
    ↓
VyOS Device (1.4 or 1.5)
```

Every feature exposes a `/capabilities` endpoint that tells the frontend which features are available for the connected VyOS version. The frontend conditionally shows/hides features based on these capabilities.

> [!NOTE]  
> This design ensures that VyManager remains compatible with future VyOS releases without requiring major rewrites.

---

## 🧰 Tech Stack

### Frontend
- **Framework**: Next.js 16 (App Router)
- **Language**: TypeScript
- **Styling**: Tailwind CSS v4
- **UI Components**: shadcn/ui
- **Icons**: Lucide React
- **Authentication**: Better‑auth
- **State Management**: Zustand
- **Database ORM**: Prisma

### Backend
- **Framework**: FastAPI
- **Language**: Python 3.11+
- **VyOS SDK**: pyvyos (custom)
- **Database**: PostgreSQL
- **DB Driver**: asyncpg

### Infrastructure
- **Container**: Docker & Docker Compose
- **Database**: PostgreSQL 16
- **Container Registry**: GitHub Container Registry (ghcr.io)

---

## 👨‍💻 Development / Manual Setup

If you want to contribute or run VyManager from source, follow the instructions below.

### Frontend Development

```bash
cd frontend

# Install dependencies
npm install

# Run dev server (with hot reload)
npm run dev

# Type check
npx tsc --noEmit

# Lint
npm run lint

# Build for production
npm run build
```

### Backend Development

```bash
cd backend

# Create virtual environment
python3 -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate

# Install dependencies
pip install -r requirements.txt

# Run with auto-reload
uvicorn app:app --reload --host 0.0.0.0 --port 8000 --proxy-headers

# View API docs
# Navigate to http://localhost:8000/docs
```

### Database Migrations

```bash
cd frontend

# Generate migration after schema changes
npx prisma migrate dev --name migration_name

# Apply migrations
npx prisma migrate deploy

# View database
npx prisma studio
```

---

## 🔒 Security Considerations

- **Always** change default secrets (`BETTER_AUTH_SECRET`, database password) before deploying.
- Use **HTTPS** in production (place a reverse proxy like Nginx or Traefik in front).
- Store VyOS API keys securely – they are never logged or exposed.
- Regularly backup the PostgreSQL volume (`postgres_data`).
- Keep VyManager and VyOS updated.

---

## ❓ Troubleshooting

### Cannot Connect to VyOS Instance

- Verify the API key is correct and the REST/GraphQL services are enabled.
- Ensure network connectivity between VyManager and the router.
- If using self‑signed certificates, disable SSL verification or add your CA certificate (see [Custom CA Certificates](#custom-ca-certificates)).

### Containers Not Starting

Check logs:
```bash
docker compose logs postgres
docker compose logs backend
docker compose logs frontend
```

### Database Connection Failed

Ensure the `DATABASE_URL` in `.env` uses `postgres` as the hostname (the Docker service name) and the credentials match.

<!--
### Docker Desktop & KVM Limitations

> [!IMPORTANT]  
> Docker Desktop on Linux, macOS, and Windows does **not** provide KVM access to containers. If you need macvlan networking, consider running on a native Linux host or using a second macvlan interface as a workaround.

> [!NOTE]  
> The install script will detect this and warn you accordingly.
-->

### VyOS API Timeouts with Large Configurations

> [!NOTE]  
> VyOS has known performance issues with large configurations, causing commits and boot times to take longer. See [VyOS T5388](https://vyos.dev/T5388).

When making changes (e.g., reordering NAT rules) and the commit via the API takes longer than the default timeout, the operation may appear to fail or the UI may refresh before the commit completes.

**Solution:**
- Increase the **API timeout** in VyManager to a higher value (maximum 300 seconds). You can set this in the instance settings.
- Verify that the commit actually applied

### Monitoring and Console tabs do not work or connect

The monitoring and console pages open WebSocket connections to the same origin at /vyos/monitoring/ws/... and /vyos/console/ws/...; the proxy must upgrade those paths and forward them to the backend, or those two pages will not work.

**Solution:**
- These pages need per-instance SSH set up first (Site Manager → edit instance → SSH); the page says so if the key is missing. Verify the public key is committed on the router and the SSH port is reachable.
- Put a reverse proxy with TLS in front of VyManager: https://docs.vyprojects.org/operations/reverse-proxy/
- The backend checks the WebSocket Origin header against TRUSTED_ORIGINS — the browser URL must be listed there.

### SSH Key Generation Fails

If you see **"Failed to generate SSH key"** when setting up SSH for real-time monitoring, the `SSH_ENCRYPTION_KEY` is most likely missing from your `.env` file.

**Cause:**  
VyManager uses this key to encrypt the generated SSH private key before storing it in the database. Without it, generation cannot complete.

**Solution:**
1. Generate a strong hex key:
   ```bash
   openssl rand -hex 32
   ```
2. Add it to your `.env`:
   ```env
   SSH_ENCRYPTION_KEY=your-generated-hex-key
   ```
3. Restart the backend container:
   ```bash
   docker compose restart backend
   ```
4. Try generating the SSH key again via the VyManager UI.

> [!IMPORTANT]  
> Also verify that you have entered the correct SSH username and port. The SSH service on VyOS must be running and the user must have sufficient privileges.

> [!TIP]  
> Check the backend logs for errors:
> ```bash
> docker compose logs backend | grep -i ssh
> ```

---

## 🤖 AI Integration with VyMCP

> **Want to let AI agents manage your VyOS routers?**  
> Check out **[VyMCP](https://github.com/Community-VyProjects/VyMCP)** – an MCP server that wraps the VyManager API, giving Claude, IDEs, and automation tools safe, audited access to your routers.

<img width="1587" height="825" alt="image" src="https://github.com/user-attachments/assets/7c4863ac-988f-44c7-ac48-462d6c881793" />

VyMCP inherits VyManager's **per‑user authentication, RBAC, audit logging, and commit‑confirm safety** – so every action is attributed, scoped, and reversible.

- **Read‑only by default** – write tools are opt‑in via `VYMANAGER_ENABLE_WRITES=true`
- **Propose → apply** flow – changes are reviewed before execution
- **Token‑scoped** – restrict to specific sites or instances

[![VyMCP GitHub](https://img.shields.io/badge/GitHub-VyMCP-181717?style=flat-square&logo=github)](https://github.com/Community-VyProjects/VyMCP)

---

## 🤝 Contributing

We welcome contributions! Please see our [CONTRIBUTING.md](https://github.com/Community-VyProjects/VyManager/blob/main/CONTRIBUTING.md) for guidelines.

1. Fork the repository.
2. Create a feature branch (`git checkout -b feat/amazing-feature`).
3. Commit your changes (`git commit -m 'feat: add amazing feature'`).
4. Push to the branch (`git push origin feat/amazing-feature`).
5. Open a Pull Request.

---

## 📄 License

See [LICENSE.md](https://github.com/Community-VyProjects/VyManager/blob/main/LICENSE.md) for details.

---

## 💬 Support

- **Documentation**: [https://docs.vyprojects.org/](https://docs.vyprojects.org/)
- **Issues**: [GitHub Issues](https://github.com/Community-VyProjects/VyManager/issues)
- **Discord**: [Join our community](https://discord.gg/k9SSkK7wPQ)

---

**Built with ❤️ for the VyOS community**
