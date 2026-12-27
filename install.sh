#!/usr/bin/env bash
# VyManager Installation Script
# Supports: Ubuntu/Debian, Fedora, CentOS/RHEL, Arch Linux, openSUSE
#
#   sudo bash install.sh --defaults
#
# --defaults takes the built-in ports and database user, generates the
# secrets and uses http://<host address>:3000 as the URL without asking.
# The URL is still asked when the host address cannot be detected.
# Without it every value is asked.
set -euo pipefail

# ============================================================================
# Colors & Formatting
# ============================================================================
BOLD='\033[1m'
DIM='\033[2m'
RESET='\033[0m'
CYAN='\033[36m'
GREEN='\033[32m'
YELLOW='\033[33m'
RED='\033[31m'
MAGENTA='\033[35m'

# ============================================================================
# UI Helpers
# ============================================================================
banner() {
  # Without a terminal (cloud-init, ssh without a tty) there is nothing to clear.
  clear 2>/dev/null || true
  echo -e "${CYAN}${BOLD}"
  echo "  ╔═══════════════════════════════════════════════╗"
  echo "  ║             VyManager Installer               ║"
  echo "  ║       Professional VyOS Management            ║"
  echo "  ╚═══════════════════════════════════════════════╝"
  echo -e "${RESET}"
}

info()    { echo -e "  ${CYAN}▸${RESET} $1"; }
success() { echo -e "  ${GREEN}✓${RESET} $1"; }
warn()    { echo -e "  ${YELLOW}!${RESET} $1"; }
fail()    { echo -e "  ${RED}✗${RESET} $1"; exit 1; }
step()    { echo -e "\n  ${MAGENTA}${BOLD}[$1/$TOTAL_STEPS]${RESET} ${BOLD}$2${RESET}\n"; }

prompt() {
  local var_name="$1" prompt_text="$2" default="${3:-}"
  if [[ -n "$default" && $DEFAULTS -eq 1 ]]; then
    info "${prompt_text}: ${BOLD}${default}${RESET}"
    input="$default"
  elif [[ -n "$default" ]]; then
    echo -en "  ${CYAN}?${RESET} ${prompt_text} ${DIM}(${default})${RESET}: "
    read -r input || fail "No answer for: ${prompt_text}"
    input="${input:-$default}"
  else
    echo -en "  ${CYAN}?${RESET} ${prompt_text}: "
    read -r input || fail "No answer for: ${prompt_text}"
    while [[ -z "$input" ]]; do
      echo -en "  ${RED}!${RESET} This field is required: "
      read -r input || fail "No answer for: ${prompt_text}"
    done
  fi
  # Safe assignment without eval
  printf -v "$var_name" "%s" "$input"
}

prompt_secret() {
  local var_name="$1" prompt_text="$2"
  echo -en "  ${CYAN}?${RESET} ${prompt_text}: "
  read -rs input || fail "No answer for: ${prompt_text}"
  echo
  while [[ -z "$input" ]]; do
    echo -en "  ${RED}!${RESET} This field is required: "
    read -rs input || fail "No answer for: ${prompt_text}"
    echo
  done
  printf -v "$var_name" "%s" "$input"
}

prompt_yn() {
  local prompt_text="$1" default="${2:-y}"
  local hint="Y/n"
  [[ "$default" == "n" ]] && hint="y/N"
  echo -en "  ${CYAN}?${RESET} ${prompt_text} ${DIM}(${hint})${RESET}: "
  read -r input || true
  input="${input:-$default}"
  [[ "${input,,}" == "y" ]]
}

divider() {
  echo -e "  ${DIM}─────────────────────────────────────────────${RESET}"
}

# ============================================================================
# Detect Distro
# ============================================================================
detect_distro() {
  if [[ -f /etc/os-release ]]; then
    . /etc/os-release
    DISTRO="${ID}"
    DISTRO_FAMILY="${ID_LIKE:-$ID}"
  else
    fail "Cannot detect Linux distribution"
  fi
}

# ============================================================================
# Install Docker
# ============================================================================
install_docker() {
  if command -v docker &>/dev/null; then
    success "Docker is already installed ($(docker --version | cut -d' ' -f3 | tr -d ','))"
    return
  fi

  info "Installing Docker for ${BOLD}${DISTRO}${RESET}..."

  case "$DISTRO" in
    ubuntu|debian)
      apt-get update -qq
      apt-get install -y -qq ca-certificates curl gnupg >/dev/null
      install -m 0755 -d /etc/apt/keyrings
      curl -fsSL "https://download.docker.com/linux/${DISTRO}/gpg" | gpg --dearmor -o /etc/apt/keyrings/docker.gpg
      chmod a+r /etc/apt/keyrings/docker.gpg
      echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/${DISTRO} $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
        > /etc/apt/sources.list.d/docker.list
      apt-get update -qq
      apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-compose-plugin >/dev/null
      ;;
    fedora)
      dnf install -y -q dnf-plugins-core >/dev/null
      dnf config-manager addrepo --from-repofile=https://download.docker.com/linux/fedora/docker-ce.repo
      dnf install -y -q docker-ce docker-ce-cli containerd.io docker-compose-plugin >/dev/null
      ;;
    centos|rhel|rocky|alma)
      yum install -y -q yum-utils >/dev/null
      yum-config-manager --add-repo https://download.docker.com/linux/centos/docker-ce.repo >/dev/null
      yum install -y -q docker-ce docker-ce-cli containerd.io docker-compose-plugin >/dev/null
      ;;
    arch|manjaro)
      pacman -Sy --noconfirm --quiet docker docker-compose >/dev/null
      ;;
    opensuse*|sles)
      zypper install -y -q docker docker-compose >/dev/null
      ;;
    *)
      fail "Unsupported distribution: ${DISTRO}. Install Docker manually and re-run this script."
      ;;
  esac

  systemctl enable --now docker >/dev/null 2>&1
  success "Docker installed successfully"
}

# ============================================================================
# Check KVM / Docker Desktop warning
# ============================================================================
check_kvm_warning() {
  # Detect if running on Docker Desktop (macOS/Windows) by checking for typical
  # kernel version strings or presence of /.dockerenv with known Desktop patterns.
  # Also check if /dev/kvm exists; if not, warn about macvlan limitations.
  local kvm_warned=0
  if [ ! -e /dev/kvm ]; then
    # If /dev/kvm is missing, we are likely not on a bare-metal KVM host.
    # Additionally, check if we are inside a Docker container (e.g., Docker Desktop).
    if grep -q "Docker Desktop" /proc/version 2>/dev/null || \
       grep -q "moby" /proc/version 2>/dev/null || \
       grep -q "Microsoft" /proc/version 2>/dev/null; then
      warn "Docker Desktop detected (macOS/Windows) – KVM is not available."
      warn "macvlan networking will not work. Consider using a native Linux host."
      kvm_warned=1
    else
      # Could be a Linux host without KVM support (e.g., VM without nested virt)
      warn "/dev/kvm not found. If you are using Docker Desktop, macvlan will not work."
      warn "For production, we recommend a native Linux host with KVM support."
      kvm_warned=1
    fi
  fi
  if [ $kvm_warned -eq 1 ]; then
    echo -e "  ${DIM}See: https://docs.vyprojects.org/ for more details.${RESET}\n"
  fi
}

# ============================================================================
# Generate Secrets
# ============================================================================
generate_secret() {
  openssl rand -base64 32
}

generate_hex() {
  openssl rand -hex 32
}

generate_db_pass() {
  # Alphanumeric only — avoids URL-encoding issues in DATABASE_URL
  # and special character issues with PostgreSQL connection strings
  openssl rand -base64 32 | tr -dc 'A-Za-z0-9' | head -c 32
}

# ============================================================================
# Default application URL
# ============================================================================
route_source() {
  # The source address in the output of "ip route get"; nothing when there is none.
  awk '{ for (i = 1; i < NF; i++) if ($i == "src") { print $(i + 1); exit } }'
}

host_address() {
  # The IPv4 address this host reaches other networks from. No packet is sent.
  ip -4 route get 1.1.1.1 2>/dev/null | route_source || true
}

default_app_url() {
  # What the URL prompt offers. With --defaults it is the host's own address,
  # or nothing when that cannot be detected, so the URL is asked.
  local address="$1"
  if [[ $DEFAULTS -ne 1 ]]; then
    echo "http://localhost:3000"
  elif [[ -n "$address" ]]; then
    echo "http://${address}:3000"
  fi
}

# ============================================================================
# Main
# ============================================================================
TOTAL_STEPS=6
INSTALL_DIR="/opt/vymanager"
REGISTRY="ghcr.io/community-vyprojects/vymanager"

DEFAULTS=0
MODE=""
for arg in "$@"; do
  case "$arg" in
    --defaults) DEFAULTS=1 ;;
    --self-test) MODE="$arg" ;;
    *) fail "Unknown option ${arg}. Usage: sudo bash install.sh [--defaults]" ;;
  esac
done

if [[ "$MODE" == "--self-test" ]]; then
  got="$(DEFAULTS=1; prompt v "Frontend port" "3000" <<<"3001" >/dev/null; echo "$v")"
  [[ "$got" == "3000" ]] || fail "--defaults should take a default without asking"
  got="$(DEFAULTS=1; prompt v "Application URL" <<<"https://vym.example.com" >/dev/null; echo "$v")"
  [[ "$got" == "https://vym.example.com" ]] || fail "--defaults should still ask for a value with no default"
  got="$(DEFAULTS=0; prompt v "Frontend port" "3000" <<<"3001" >/dev/null; echo "$v")"
  [[ "$got" == "3001" ]] || fail "without --defaults a default should still be asked"
  # Each read of a value, at the end of input: errexit is on inside, as it is in a real run.
  set +e
  ended=(
    "$(set -e; DEFAULTS=0; prompt v "Q" "3000" </dev/null 2>&1)"
    "$(set -e; prompt v "Q" </dev/null 2>&1)"
    "$(set -e; prompt v "Q" <<<"" 2>&1)"
    "$(set -e; prompt_secret v "Q" </dev/null 2>&1)"
    "$(set -e; prompt_secret v "Q" <<<"" 2>&1)"
  )
  set -e
  for got in "${ended[@]}"; do
    [[ "$got" == *"No answer for: Q"* ]] || fail "a question with no answer should say so and stop"
  done
  prompt_yn "Q" "y" </dev/null >/dev/null || fail "a yes/no question with no answer should take its default"
  if prompt_yn "Q" "n" </dev/null >/dev/null; then fail "a yes/no question with no answer should take its default"; fi
  got="$(echo "1.1.1.1 via 192.0.2.1 dev eth0 src 192.0.2.10 uid 0" | route_source)"
  [[ "$got" == "192.0.2.10" ]] || fail "route_source should give the source address"
  got="$(echo "" | route_source)"
  [[ -z "$got" ]] || fail "route_source should give nothing without a route"
  got="$(DEFAULTS=1; default_app_url 192.0.2.10)"
  [[ "$got" == "http://192.0.2.10:3000" ]] || fail "--defaults should offer the host address as the URL"
  got="$(DEFAULTS=1; default_app_url "")"
  [[ -z "$got" ]] || fail "--defaults should offer no URL when the host address is unknown"
  got="$(DEFAULTS=0; default_app_url 192.0.2.10)"
  [[ "$got" == "http://localhost:3000" ]] || fail "without --defaults the URL default should be unchanged"
  echo "self-test ok (--defaults $([[ $DEFAULTS -eq 1 ]] && echo on || echo off))"
  exit 0
fi

banner

# Pre-flight checks
[[ $EUID -ne 0 ]] && fail "Please run as root: ${BOLD}sudo bash install.sh${RESET}"

# A second run would write new secrets over the ones the database and the stored keys were made with.
if [[ -e "${INSTALL_DIR}/.env" ]]; then
  fail "VyManager is already installed in ${INSTALL_DIR}. To update it: cd ${INSTALL_DIR} && docker compose pull && docker compose up -d"
fi

detect_distro
success "Detected: ${BOLD}${DISTRO}${RESET}"
echo

# ──────────────────────────────────────────────────────────────────────────────
step 1 "Install Docker"
# ──────────────────────────────────────────────────────────────────────────────
install_docker

# ──────────────────────────────────────────────────────────────────────────────
# [DISABLED] KVM warning
# ──────────────────────────────────────────────────────────────────────────────
# check_kvm_warning

# ──────────────────────────────────────────────────────────────────────────────
step 2 "Configure VyManager"
# ──────────────────────────────────────────────────────────────────────────────
info "Answer the following to configure your deployment.\n"

prompt       APP_URL       "Application URL (e.g. https://vymanager.example.com)" "$(default_app_url "$(host_address)")"
prompt       FRONTEND_PORT "Frontend port" "3000"
prompt       BACKEND_PORT  "Backend port" "8000"

divider

prompt DB_USER "PostgreSQL username" "vymanager"
DB_PASS=$(generate_db_pass)
success "PostgreSQL password generated"

divider

if [[ $DEFAULTS -eq 1 ]] || prompt_yn "Generate random secrets automatically?" "y"; then
  AUTH_SECRET=$(generate_secret)
  SSH_KEY=$(generate_hex)
  success "Secrets generated"
else
  prompt_secret AUTH_SECRET "Better Auth secret (base64 string)"
  prompt_secret SSH_KEY     "SSH encryption key (64-char hex)"
fi

echo

# ──────────────────────────────────────────────────────────────────────────────
step 3 "Create installation directory"
# ──────────────────────────────────────────────────────────────────────────────
# Both files hold secrets: nothing in the directory is readable by another account.
umask 077
mkdir -p "${INSTALL_DIR}"
chmod 700 "${INSTALL_DIR}"
success "Created ${INSTALL_DIR}"

# ──────────────────────────────────────────────────────────────────────────────
step 4 "Write configuration files"
# ──────────────────────────────────────────────────────────────────────────────
DB_URL="postgresql://${DB_USER}:${DB_PASS}@postgres:5432/vymanager"

# -- docker-compose.yml --
cat > "${INSTALL_DIR}/docker-compose.yml" <<YAML
services:
  postgres:
    image: postgres:16-alpine
    container_name: vymanager-postgres
    environment:
      POSTGRES_USER: ${DB_USER}
      POSTGRES_PASSWORD: ${DB_PASS}
      POSTGRES_DB: vymanager
    volumes:
      - postgres_data:/var/lib/postgresql/data
    restart: unless-stopped
    networks:
      - vymanager
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ${DB_USER} -d vymanager"]
      interval: 10s
      timeout: 5s
      retries: 5
      start_period: 10s

  migrate:
    image: ${REGISTRY}-frontend:beta
    container_name: vymanager-migrate
    entrypoint: ["sh", "-c", "npx prisma generate && npx prisma migrate deploy"]
    env_file:
      - .env
    restart: "no"
    networks:
      - vymanager
    depends_on:
      postgres:
        condition: service_healthy

  backend:
    image: ${REGISTRY}-backend:beta
    container_name: vymanager-backend
    ports:
      - "${BACKEND_PORT}:8000"
    env_file:
      - .env
    restart: unless-stopped
    networks:
      - vymanager
    depends_on:
      postgres:
        condition: service_healthy
      migrate:
        condition: service_completed_successfully
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:8000/"]
      interval: 30s
      timeout: 10s
      retries: 10
      start_period: 40s

  frontend:
    image: ${REGISTRY}-frontend:beta
    container_name: vymanager-frontend
    ports:
      - "${FRONTEND_PORT}:3000"
    env_file:
      - .env
    restart: unless-stopped
    networks:
      - vymanager
    depends_on:
      postgres:
        condition: service_healthy
      migrate:
        condition: service_completed_successfully

networks:
  vymanager:
    driver: bridge

volumes:
  postgres_data:
    driver: local
YAML
success "docker-compose.yml"

# Build TRUSTED_ORIGINS (app URL + common local origins)
TRUSTED_ORIGINS="${APP_URL},http://localhost:${FRONTEND_PORT}"

# -- .env --
cat > "${INSTALL_DIR}/.env" <<EOF
# VyManager Configuration
# Generated by install.sh

# ============================================================================
# Application Environment
# ============================================================================
NODE_ENV=production

# ============================================================================
# Better Auth Configuration
# ============================================================================
BETTER_AUTH_SECRET=${AUTH_SECRET}
BETTER_AUTH_URL=${APP_URL}
NEXT_PUBLIC_APP_URL=${APP_URL}

# ============================================================================
# Backend / Frontend
# ============================================================================
BACKEND_URL=http://backend:8000
FRONTEND_URL=${APP_URL}
SSH_ENCRYPTION_KEY=${SSH_KEY}

# Trusted origins for CORS (comma-separated list)
TRUSTED_ORIGINS=${TRUSTED_ORIGINS}

# ============================================================================
# Database
# ============================================================================
DATABASE_URL=${DB_URL}
EOF
success ".env"

# ──────────────────────────────────────────────────────────────────────────────
step 5 "Pull images & start VyManager"
# ──────────────────────────────────────────────────────────────────────────────
info "Pulling Docker images...\n"
docker compose -f "${INSTALL_DIR}/docker-compose.yml" pull

echo
info "Starting services...\n"
docker compose -f "${INSTALL_DIR}/docker-compose.yml" up -d

# ──────────────────────────────────────────────────────────────────────────────
# Done
# ──────────────────────────────────────────────────────────────────────────────
echo
echo -e "  ${GREEN}${BOLD}═══════════════════════════════════════════════${RESET}"
echo -e "  ${GREEN}${BOLD}  VyManager is running!${RESET}"
echo -e "  ${GREEN}${BOLD}═══════════════════════════════════════════════${RESET}"
echo
info "URL:        ${BOLD}${APP_URL}${RESET}"
info "Install:    ${BOLD}${INSTALL_DIR}${RESET}"
echo
info "Manage with:"
echo -e "    ${DIM}cd ${INSTALL_DIR}${RESET}"
echo -e "    ${DIM}docker compose logs -f        ${RESET}${DIM}# view logs${RESET}"
echo -e "    ${DIM}docker compose pull && \\\\${RESET}"
echo -e "    ${DIM}docker compose down && \\\\${RESET}"
echo -e "    ${DIM}docker compose up -d           ${RESET}${DIM}# update${RESET}"
echo