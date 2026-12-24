#!/bin/vbash
# VyManager on-box installer for VyOS 1.4 and 1.5.
#
# Download, read, then run. Do not pipe curl into vbash.
#
#   curl -fsSL https://raw.githubusercontent.com/Community-VyProjects/VyManager/beta/install-vyos.sh -o install-vyos.sh
#   less install-vyos.sh
#   vbash install-vyos.sh --defaults
#
# From a git clone of the beta branch:
#
#   vbash install-vyos.sh --defaults
#
# --defaults takes every detected or built-in value without asking. A value
# that cannot be detected is still asked. Without it every value is asked.
#
# On a router with nothing set up it offers to set up the internet port and a
# home network with DHCP too.
#
# Walks through SSH, HTTPS API, GraphQL, VyManager's own login user, and the
# three containers.
# Prints the exact set list and requires yes before commit; save.
# Does not write firewall, source NAT, or zone-policy.
# Writes dest NAT (not container ports): VyOS cannot publish ports on a
# user-defined container network. Stops at a set the router refuses, and
# discards a commit that fails. Pulled images may stay.

if [ -n "${BASH_VERSION:-}" ]; then
  set -eu
fi

REGISTRY="ghcr.io/community-vyprojects"
FRONTEND_IMAGE="${REGISTRY}/vymanager-frontend:beta"
BACKEND_IMAGE="${REGISTRY}/vymanager-backend:beta"
POSTGRES_IMAGE="postgres:16-alpine"
NET_NAME="vymanager"
VOL_PG="/config/containers/vymanager-postgres"
KEY_ID="vymanager"
# The login user VyManager uses over SSH, and the name its key has under it:
# MANAGED_USER and key_name(INSTANCE_ID) of the backend (router_access.py).
SSH_USER="vymanager"
SSH_KEY_NAME="vymanager-appliance_instance"
# The private key is handed to the backend container once. The backend runs
# as uid 1000, which on the router is the account RADIUS logins map to, so
# the directory it reads sits under one only root can enter.
VOL_HANDOFF="/config/containers/vymanager-handoff"
HANDOFF_DIR="${VOL_HANDOFF}/backend"
HANDOFF_KEY="${HANDOFF_DIR}/ssh_key"
HANDOFF_MOUNT="/handoff"
BACKEND_UID=1000

# Router paths. The tests run the script against a copy of them under a prefix.
ROOT="${VYMANAGER_INSTALL_ROOT:-}"
CLI_API="${ROOT}/bin/cli-shell-api"
VBASH="${ROOT}/bin/vbash"
VYATTA="${ROOT}/opt/vyatta"
# The path VyOS saves to. /config can be another mount of the same directory.
BOOT_FILE="${VYATTA}/etc/config/config.boot"
VERSION_JSON="${ROOT}/usr/share/vyos/version.json"
# Stands in for a value quote_val refuses; add_set stops the run when it sees it.
BAD_VALUE="<refused value>"
# The DHCP server of a new home network. The setup wizard knows it by this name
# (backend/router_setup.py) and puts its own in its place.
LAN_DHCP_NAME="VyManager-LAN"

CMDDIR=""
CMDNAME="cmds"
CMDFILE=""
KEY_TMP=""
SSH_PUB=""
COMMITTED=0
HANDED_ON=0
DEFAULTS=0
SET_CMDS=()
SETUP=0
WAN_PORT=""
WAN_IS_SET=0
LAN_PORT=""
LAN_CIDR=""
DNS_TAG=""

info() { echo "  > $1"; }
warn() { echo "  ! $1"; }
fail() { echo "  x $1" >&2; exit 1; }

prompt() {
  local var_name="$1" prompt_text="$2" default="${3:-}"
  local input
  if [ -n "$default" ] && [ "$DEFAULTS" -eq 1 ]; then
    info "${prompt_text}: ${default}"
    input="$default"
  elif [ -n "$default" ]; then
    echo -n "  ? ${prompt_text} [${default}]: "
    read -r input || true
    input="${input:-$default}"
  else
    echo -n "  ? ${prompt_text}: "
    read -r input || true
    while [ -z "$input" ]; do
      echo -n "  ! This field is required: "
      read -r input || fail "No answer for: ${prompt_text}"
    done
  fi
  printf -v "$var_name" "%s" "$input"
}

prompt_yn() {
  local prompt_text="$1" default="${2:-n}"
  local hint="y/N"
  [ "$default" = "y" ] && hint="Y/n"
  local input
  echo -n "  ? ${prompt_text} (${hint}): "
  read -r input || true
  input="${input:-$default}"
  case "$input" in
    y|Y|yes|YES) return 0 ;;
    *) return 1 ;;
  esac
}

exists_active() {
  "$CLI_API" existsActive "$@" >/dev/null 2>&1
}

active_value() {
  "$CLI_API" returnActiveValue "$@" 2>/dev/null || true
}

iface_owning_ip() {
  ip -o addr show 2>/dev/null | awk -v ip="$1" '$4 ~ ("^" ip "/") { gsub(/@.*$/, "", $2); print $2; exit }'
}

load_nat_dest_rules() {
  NAT_USED_RULES="$("$CLI_API" listNodes nat destination rule 2>/dev/null | tr -s '[:space:]' ' ')"
}

nat_rule_taken() {
  echo " ${NAT_USED_RULES} " | grep -q " ${1} "
}

next_free_nat_rule() {
  local n=9000
  while [ "$n" -le 9999 ]; do
    if ! nat_rule_taken "$n"; then
      echo "$n"
      return 0
    fi
    n=$((n + 1))
  done
  return 1
}

add_dest_nat() {
  local rule="$1" desc="$2" dport="$3" xaddr="$4" xport="$5"
  add_set "nat destination rule ${rule} description $(quote_val "$desc")"
  add_set "nat destination rule ${rule} destination address $(quote_val "$UI_IP")"
  add_set "nat destination rule ${rule} destination port ${dport}"
  add_set "nat destination rule ${rule} inbound-interface name $(quote_val "$NAT_IF")"
  add_set "nat destination rule ${rule} protocol tcp"
  add_set "nat destination rule ${rule} translation address $(quote_val "$xaddr")"
  add_set "nat destination rule ${rule} translation port ${xport}"
}

rand_hex() {
  python3 -c "import secrets; print(secrets.token_hex(${1:-32}))"
}

rand_alnum() {
  python3 -c "import secrets,string; a=string.ascii_letters+string.digits; print(''.join(secrets.choice(a) for _ in range(${1:-32})))"
}

build_database_url() {
  printf "postgresql://vymanager:%s" "$1"
  printf "@%s:5432/vymanager" "$2"
}

iputil() {
  python3 - "$@" <<'PY'
import ipaddress
import re
import sys

def parse(s):
    return ipaddress.ip_address(s.split("%", 1)[0])

def usable(s):
    try:
        a = parse(s)
    except ValueError:
        return False
    return not (a.is_loopback or a.is_link_local or a.is_multicast or a.is_unspecified)

def rank(s):
    a = parse(s)
    if a.version == 4:
        if (
            a in ipaddress.ip_network("10.0.0.0/8")
            or a in ipaddress.ip_network("192.168.0.0/16")
            or a in ipaddress.ip_network("172.16.0.0/12")
        ):
            return 0
        if a in ipaddress.ip_network("100.64.0.0/10"):
            return 2
        return 3
    if a.is_private:
        return 1
    return 3

def networks(items):
    found = []
    for item in items:
        try:
            net = ipaddress.ip_network(item, strict=False)
        except ValueError:
            continue
        if net.version == 4:
            found.append(net)
    return found

cmd = sys.argv[1]
args = sys.argv[2:]
if cmd == "usable":
    sys.exit(0 if usable(args[0]) else 1)
if cmd == "is-v6":
    try:
        sys.exit(0 if parse(args[0]).version == 6 else 1)
    except ValueError:
        sys.exit(1)
if cmd == "url":
    ip, port = args[0], args[1]
    if parse(ip).version == 6:
        print("http://[%s]:%s" % (ip, port))
    else:
        print("http://%s:%s" % (ip, port))
    sys.exit(0)
if cmd == "listen-fmt":
    ip, port = args[0], args[1]
    if parse(ip).version == 6:
        print("[%s]:%s" % (ip, port))
    else:
        print("%s:%s" % (ip, port))
    sys.exit(0)
if cmd == "pick-default":
    # The one address that is clearly the home network's, else nothing: not a
    # public one. SSH's address goes first, and an address on the way to the
    # internet counts only when there is no other, and not a provider's shared
    # one (100.64.0.0/10), which its other customers can reach.
    ssh, wan = args[0], args[1].split()
    addrs = {a for a in [ssh, *args[2:]] if a and usable(a) and parse(a).version == 4}
    lan = [a for a in addrs if rank(a) <= 2 and a not in wan]
    if ssh in lan:
        lan = [ssh]
    found = lan or [a for a in addrs if rank(a) == 0]
    if len(found) != 1:
        sys.exit(1)
    print(found[0])
    sys.exit(0)
if cmd == "lan-free":
    used = networks(args)
    for offer in ("192.168.1.1/24", "192.168.2.1/24", "192.168.100.1/24", "10.0.0.1/24", "172.16.0.1/24"):
        if not any(ipaddress.ip_interface(offer).network.overlaps(net) for net in used):
            print(offer)
            sys.exit(0)
    sys.exit(1)
if cmd == "lan-plan":
    # Address, with its prefix length, network, and first and last address to hand out: the upper half
    # of the longer side of the router's own, as the setup wizard does.
    try:
        lan = ipaddress.IPv4Interface(args[0])
    except ValueError:
        sys.exit(1)
    net, own = lan.network, int(lan.ip)
    first, last = int(net.network_address) + 1, int(net.broadcast_address) - 1
    if not re.fullmatch(r"[0-9.]+/[0-9]+", args[0]) or not 16 <= net.prefixlen <= 28 or not first <= own <= last or rank(str(lan.ip)) != 0:
        sys.exit(1)
    if any(net.overlaps(other) for other in networks(args[1:])):
        sys.exit(2)
    low, high = max(((first, own - 1), (own + 1, last)), key=lambda side: side[1] - side[0])
    start = max(low + (high - low) // 2, high - 999)
    print(lan.ip, lan.with_prefixlen, net, ipaddress.ip_address(start), ipaddress.ip_address(high))
    sys.exit(0)
if cmd == "filter-prefix":
    prefix = ipaddress.ip_network(args[0], strict=False)
    for a in args[1:]:
        if not a or not usable(a):
            continue
        if parse(a) in prefix:
            continue
        print(a)
    sys.exit(0)
if cmd == "prefix-free":
    host = []
    for s in args:
        if not s:
            continue
        try:
            host.append(parse(s))
        except ValueError:
            try:
                host.append(ipaddress.ip_network(s, strict=False))
            except ValueError:
                continue
    for n in range(255, 239, -1):
        net = ipaddress.ip_network("172.31.%d.0/24" % n)
        v6net = ipaddress.ip_network("fd00:7e:31:%d::/64" % n)
        clash = False
        for item in host:
            if isinstance(item, (ipaddress.IPv4Network, ipaddress.IPv6Network)):
                if item.overlaps(net) or item.overlaps(v6net):
                    clash = True
                    break
            elif item in net or item in v6net:
                clash = True
                break
        if not clash:
            print(
                "172.31.%d.0/24 172.31.%d.1 172.31.%d.2 172.31.%d.3 172.31.%d.4 "
                "fd00:7e:31:%d::/64 fd00:7e:31:%d::1 fd00:7e:31:%d::3"
                % (n, n, n, n, n, n, n, n)
            )
            sys.exit(0)
    sys.exit(1)
if cmd == "from-v4-prefix":
    net = ipaddress.ip_network(args[0], strict=False)
    if net.version != 4 or net.prefixlen != 24:
        sys.exit(1)
    hosts = list(net.hosts())
    n = int(str(net.network_address).split(".")[2])
    print(
        "%s %s %s %s %s fd00:7e:31:%d::/64 fd00:7e:31:%d::1 fd00:7e:31:%d::3"
        % (net, hosts[0], hosts[1], hosts[2], hosts[3], n, n, n)
    )
    sys.exit(0)
sys.stderr.write("unknown iputil command\n")
sys.exit(2)
PY
}

build_app_url() {
  iputil url "$1" "$2"
}

quote_val() {
  # Runs inside $(...), where an exit ends only the subshell: add_set stops the run.
  case "$1" in
    *"'"*|*"\`"*|*\\*|*$'\n'*|*'$'*|*';'*|*'|'*)
      printf "%s" "$BAD_VALUE"
      return 1
      ;;
  esac
  printf "'%s'" "$1"
}

redact_set_line() {
  printf "%s\n" "$1" | sed -E \
    -e "s/(POSTGRES_PASSWORD value )'[^']*'/\1'<redacted>'/" \
    -e "s/(DATABASE_URL value )'[^']*'/\1'<redacted>'/" \
    -e "s/(BETTER_AUTH_SECRET value )'[^']*'/\1'<redacted>'/" \
    -e "s/(SSH_ENCRYPTION_KEY value )'[^']*'/\1'<redacted>'/" \
    -e "s/(VYMANAGER_APPLIANCE_API_KEY value )'[^']*'/\1'<redacted>'/" \
    -e "s/( keys id ${KEY_ID} key )'[^']*'/\1'<redacted>'/"
}

add_set() {
  case "$*" in
    *"$BAD_VALUE"*) fail "Value contains a character that cannot be put in a set command" ;;
  esac
  SET_CMDS+=("set $*")
}

add_https_rest_if_15() {
  if [ "$FAMILY" = "1.5" ]; then
    add_set "service https api rest"
  fi
}

add_network_gateway_if_15() {
  if [ "$FAMILY" = "1.5" ]; then
    add_set "container network ${NET_NAME} gateway $(quote_val "$1")"
  fi
}

in_cmd_dir() {
  # Runs a command inside the directory this run made for the list, and in no
  # other: once that directory is gone, its name in the shared temporary
  # directory is any account's to take, for a directory or for a link.
  ( cd -P -- "${CMDDIR:-}" 2>/dev/null && [ "$(pwd -P)" = "$CMDDIR" ] && [ -O . ] && "$@" )
}

cleanup_cmds() {
  in_cmd_dir rm -f "$CMDNAME" 2>/dev/null || true
  cleanup_cmd_dir
}

cleanup_cmd_dir() {
  # Goes once it is empty: the other process may still hold its copy of the list
  # in it. A directory of another account under the name is not removed by this.
  if [ -n "${CMDDIR:-}" ]; then
    rmdir "$CMDDIR" 2>/dev/null || true
  fi
}

make_key() {
  KEY_TMP="$(mktemp -d "${ROOT}/tmp/vymanager-key.XXXXXX")"
  ssh-keygen -q -t ed25519 -N "" -C "$SSH_KEY_NAME" -f "${KEY_TMP}/ssh_key"
  SSH_PUB="$(awk '{print $2}' "${KEY_TMP}/ssh_key.pub")"
  [ -n "$SSH_PUB" ] || fail "Could not generate an SSH key"
}

cleanup_key_tmp() {
  if [ -n "${KEY_TMP:-}" ] && [ -d "$KEY_TMP" ]; then
    rm -f "${KEY_TMP}/ssh_key" "${KEY_TMP}/ssh_key.pub"
    rmdir "$KEY_TMP"
  fi
  KEY_TMP=""
}

hand_over_key() {
  sudo mkdir -p "$HANDOFF_DIR"
  sudo chown root:root "$VOL_HANDOFF"
  sudo chmod 700 "$VOL_HANDOFF"
  sudo chown "${BACKEND_UID}:${BACKEND_UID}" "$HANDOFF_DIR"
  sudo chmod 700 "$HANDOFF_DIR"
  export VYMANAGER_INSTALL_HANDOFF=1
  sudo install -m 600 -o "$BACKEND_UID" -g "$BACKEND_UID" "${KEY_TMP}/ssh_key" "$HANDOFF_KEY"
  cleanup_key_tmp
}

cleanup() {
  # Runs on every exit of the process that asks and of the one that commits.
  # A key this run handed over is deleted unless the commit went through.
  cleanup_key_tmp
  if [ -n "$DNS_TAG" ]; then
    sudo vyos-hostsd-client --delete-name-server-tags-system "$DNS_TAG" --apply >/dev/null 2>&1 || true
  fi
  if [ "$HANDED_ON" -eq 1 ]; then
    # The committing process takes the command file under another name once it
    # cleans up for itself. Whoever still finds the first name owns the cleanup.
    if in_cmd_dir rm "$CMDNAME" 2>/dev/null && [ "${VYMANAGER_INSTALL_HANDOFF:-0}" = "1" ]; then
      sudo rm -f "$HANDOFF_KEY"
    fi
    cleanup_cmd_dir
    return 0
  fi
  cleanup_cmds
  if [ "$COMMITTED" -ne 1 ] && [ "${VYMANAGER_INSTALL_HANDOFF:-0}" = "1" ]; then
    sudo rm -f "$HANDOFF_KEY"
  fi
}

require_vyos() {
  if [ ! -f "$VERSION_JSON" ] && [ ! -d "$VYATTA" ]; then
    fail "This script runs on a VyOS router. For Linux, use install.sh."
  fi
  if [ "$(id -u)" -eq 0 ]; then
    fail "Run as the vyos user, not root: vbash install-vyos.sh"
  fi
  if [ -e "${ROOT}/var/run/vyconf_backend" ]; then
    fail "This router uses VyOS's new configuration backend (vyconf), which the installer does not support."
  fi
  # VyOS's configuration daemon writes to the same output. It may not open this
  # user's file in /tmp, dies of that, and the commit then waits for ever.
  if [ -f /dev/stdout ] || [ -f /dev/stderr ]; then
    fail "Do not send the output to a file. To keep a copy, use: script install.log"
  fi
}

detect_vyos_family() {
  local ver=""
  if [ -f "$VERSION_JSON" ]; then
    ver="$(python3 -c "import json, sys; print(json.load(open(sys.argv[1])).get('version',''))" "$VERSION_JSON" 2>/dev/null || true)"
  fi
  case "$ver" in
    1.4*) echo "1.4" ;;
    *) echo "1.5" ;;
  esac
}

ssh_server_ip() {
  local c="${SSH_CONNECTION:-}"
  if [ -n "$c" ]; then
    set -f
    # client_ip client_port server_ip server_port
    set -- $c
    set +f
    if [ "$#" -ge 3 ]; then
      echo "$3"
      return
    fi
  fi
  echo ""
}

list_host_ips() {
  {
    ip -4 -o addr show scope global 2>/dev/null || true
    ip -6 -o addr show scope global 2>/dev/null || true
  } | awk '{print $4}' | cut -d/ -f1
}

host_routes() {
  ip -4 route show 2>/dev/null | awk '{print $1}' | grep '/' || true
  ip -6 route show 2>/dev/null | awk '{print $1}' | grep '/' || true
}

https_port_now() {
  local p
  p="$(active_value service https port)"
  if [ -n "$p" ]; then
    echo "$p"
  else
    echo "443"
  fi
}

list_vrfs() {
  if exists_active vrf; then
    "$CLI_API" listNodes vrf name 2>/dev/null || true
  fi
}

default_route_devs() {
  ip -4 route show default 2>/dev/null | awk '$1 == "default" { for (i = 2; i < NF; i++) if ($i == "dev") print $(i + 1) }' | sort -u
}

wan_ips() {
  local dev
  for dev in $(default_route_devs); do
    ip -4 -o addr show 2>/dev/null | awk -v dev="$dev" '{ name = $2; gsub(/@.*$/, "", name); if (name == dev) { sub(/\/.*$/, "", $4); print $4 } }'
  done
}

# --- A router with no home network yet

free_ports() {
  # Physical ports that can be used: not one that is turned off in the config.
  local path port
  for path in "${ROOT}"/sys/class/net/eth*; do
    port="${path##*/}"
    case "${port#eth}" in
      ''|*[!0-9]*) continue ;;
    esac
    exists_active interfaces ethernet "$port" disable || echo "$port"
  done | sort -V
}

pppoe_on() {
  local name source
  for name in $("$CLI_API" listActiveNodes interfaces pppoe 2>/dev/null | tr -d "'"); do
    source="$(active_value interfaces pppoe "$name" source-interface)"
    if [ "${source%%.*}" = "$1" ]; then
      echo "$name"
    fi
  done
}

port_is_set() {
  local leaf
  for leaf in address vif vif-s vrf ipv6; do
    if exists_active interfaces ethernet "$1" "$leaf"; then
      return 0
    fi
  done
  [ -n "$(pppoe_on "$1")" ]
}

can_set_up() {
  # Two ports or more, no home network, and nothing that says otherwise. Sets
  # WAN_PORT when the way to the internet is set by hand already.
  local kind port dev used=""
  local -a ports
  for kind in vymanager-postgres vymanager-backend vymanager-frontend; do
    exists_active container name "$kind" && return 1
  done
  for kind in dhcp-server dhcpv6-server; do
    exists_active service "$kind" && return 1
  done
  for kind in nat nat64 nat66 firewall vrf; do
    exists_active "$kind" && return 1
  done
  for kind in $("$CLI_API" listActiveNodes interfaces 2>/dev/null | tr -d "'"); do
    case "$kind" in
      ethernet|loopback|pppoe) ;;
      *) return 1 ;;
    esac
  done
  mapfile -t ports < <(free_ports)
  [ "${#ports[@]}" -ge 2 ] || return 1
  for port in "${ports[@]}"; do
    if port_is_set "$port"; then
      [ -z "$used" ] || return 1
      used="$port"
    fi
  done
  [ -n "$used" ] || return 0
  for dev in $(default_route_devs); do
    if [ "${dev%%.*}" = "$used" ] || pppoe_on "$used" | grep -qxF -- "$dev"; then
      WAN_PORT="$used"
      WAN_IS_SET=1
      return 0
    fi
  done
  return 1
}

show_ports() {
  # Sets LINKED: the ports with a cable in. A port that is down does not tell,
  # so it is brought up for the look.
  local port state up=""
  LINKED=""
  for port in "$@"; do
    if ! cat "${ROOT}/sys/class/net/${port}/carrier" >/dev/null 2>&1; then
      sudo ip link set "$port" up && up="${up} ${port}"
    fi
  done
  if [ -n "$up" ]; then
    sleep 4
  fi
  info "Ports on this router:"
  for port in "$@"; do
    state="no cable"
    if [ "$(cat "${ROOT}/sys/class/net/${port}/carrier" 2>/dev/null)" = "1" ]; then
      state="cable connected"
      LINKED="${LINKED} ${port}"
    fi
    if [ "$port" = "$WAN_PORT" ]; then
      state="${state}, internet"
    fi
    echo "    ${port}  $(cat "${ROOT}/sys/class/net/${port}/address" 2>/dev/null)  ${state}"
  done
  for port in $up; do
    sudo ip link set "$port" down || true
  done
}

is_one_of() {
  local wanted="$1" item
  shift
  for item in "$@"; do
    [ "$item" != "$wanted" ] || return 0
  done
  return 1
}

ask_home_network() {
  local port default rc=0 plan
  local -a ports others linked
  mapfile -t ports < <(free_ports)
  default="$(default_route_devs | head -n 1)"
  is_one_of "$default" "${ports[@]}" || default=""
  if [ "$WAN_IS_SET" -eq 0 ]; then
    WAN_PORT="$default"
  fi
  show_ports "${ports[@]}"
  if [ "$WAN_IS_SET" -eq 1 ]; then
    info "The internet is set up on ${WAN_PORT} already. Leaving it unchanged."
  else
    prompt WAN_PORT "Port the internet is on" "$WAN_PORT"
    is_one_of "$WAN_PORT" "${ports[@]}" || fail "No such port: ${WAN_PORT}"
  fi
  others=()
  linked=()
  for port in "${ports[@]}"; do
    [ "$port" != "$WAN_PORT" ] || continue
    others+=("$port")
    # shellcheck disable=SC2086
    if is_one_of "$port" $LINKED; then
      linked+=("$port")
    fi
  done
  default=""
  if [ "${#others[@]}" -eq 1 ]; then
    default="${others[0]}"
  elif [ "${#linked[@]}" -eq 1 ]; then
    default="${linked[0]}"
  fi
  prompt LAN_PORT "Port for your home network" "$default"
  is_one_of "$LAN_PORT" "${others[@]}" || fail "Not a free port: ${LAN_PORT}"
  # shellcheck disable=SC2086
  default="$(iputil lan-free $RAW_IPS $ROUTES)" || default=""
  prompt LAN_CIDR "Address of this router on your home network" "$default"
  # shellcheck disable=SC2086
  plan="$(iputil lan-plan "$LAN_CIDR" $RAW_IPS $ROUTES)" || rc=$?
  case "$rc" in
    0) ;;
    2) fail "${LAN_CIDR} overlaps a network this router is on already" ;;
    *) fail "Not a private IPv4 address with a prefix length from /16 to /28: ${LAN_CIDR}" ;;
  esac
  set -f
  # shellcheck disable=SC2086
  set -- $plan
  set +f
  LAN_IP="$1"
  LAN_CIDR="$2"
  LAN_NET="$3"
  LAN_FIRST="$4"
  LAN_LAST="$5"
  # shellcheck disable=SC2086
  if [ "$FAMILY" = "1.5" ] && ! is_one_of "$LAN_PORT" $LINKED; then
    warn "${LAN_PORT} has no cable. Connect a computer to it before you go on: the DHCP server"
    warn "waits five minutes for one. After that, type: restart dhcp server"
  fi
}

use_lease_dns() {
  # VyOS keeps the name servers of a lease and does not use them until
  # "system name-server" names the port. The images are pulled before that.
  # Given up again when nothing is committed, unless they were in use already.
  local tag="dhcp-${WAN_PORT}"
  if sudo vyos-hostsd-client --get-name-server-tags-system 2>/dev/null | grep -qwF -- "$tag"; then
    return 0
  fi
  DNS_TAG="$tag"
  sudo vyos-hostsd-client --add-name-server-tags-system "$DNS_TAG" --apply >/dev/null 2>&1 || true
}

add_home_network() {
  local dhcp="service dhcp-server shared-network-name ${LAN_DHCP_NAME} subnet ${LAN_NET}"
  if [ "$WAN_IS_SET" -eq 0 ]; then
    add_set "interfaces ethernet ${WAN_PORT} address dhcp"
    if ! exists_active system name-server; then
      add_set "system name-server ${WAN_PORT}"
    fi
  fi
  add_set "interfaces ethernet ${LAN_PORT} address $(quote_val "$LAN_CIDR")"
  if [ "$FAMILY" = "1.5" ]; then
    add_set "service dhcp-server listen-interface ${LAN_PORT}"
    add_set "${dhcp} subnet-id 1"
    add_set "${dhcp} option default-router ${LAN_IP}"
  else
    add_set "${dhcp} default-router ${LAN_IP}"
  fi
  add_set "${dhcp} range 0 start ${LAN_FIRST}"
  add_set "${dhcp} range 0 stop ${LAN_LAST}"
}

check_ghcr() {
  if command -v curl >/dev/null 2>&1; then
    curl -sI --max-time 8 https://ghcr.io >/dev/null 2>&1
    return $?
  fi
  ping -c 1 -W 3 ghcr.io >/dev/null 2>&1
}

pull_image() {
  local img="$1"
  if sudo podman image inspect "$img" >/dev/null 2>&1; then
    info "Image already present: $img"
    return 0
  fi
  info "Pulling $img"
  if [ -n "${PULL_VRF:-}" ]; then
    sudo ip vrf exec "$PULL_VRF" podman pull "$img"
  else
    sudo podman pull "$img"
  fi
}

boot_file_state() {
  stat -c '%i %y' "$BOOT_FILE" 2>/dev/null
}

boot_file_whole() {
  # The last line VyOS writes.
  grep -q "^// Release version:" "$BOOT_FILE" 2>/dev/null
}

apply_config() {
  # The script starts with set -eu. script-template and vyatta aliases
  # (set/commit/save) are incompatible with nounset/errexit, and aliases
  # do not expand inside this function body. Drop both and call the
  # vyatta runner directly.
  #
  # The runner answers 0 for a set the router refuses, for a commit that fails
  # and for a save that fails. So the result is looked at instead: the session
  # has the path, has no changes left, and the boot file was written.
  set +eu
  local line before
  # shellcheck disable=SC1091
  source "${VYATTA}/etc/functions/script-template"
  shopt -s expand_aliases
  echo "  > Opening configure session"
  eval "$(vyatta_configure)"
  echo "  > Applying set commands"
  while IFS= read -r line <&3; do
    # Every value in the list went through quote_val.
    eval "vyatta_cfg_run ${line}"
    if ! eval "\"\$CLI_API\" exists ${line#set }" >/dev/null 2>&1; then
      echo "  x The router refused: $(redact_set_line "$line")" >&2
      echo "  x Nothing was committed. Discarding." >&2
      vyatta_cfg_run discard
      exit 1
    fi
  done 3< "$CMDFILE"
  echo "  > commit (containers can take several minutes, no further output)"
  if ! vyatta_cfg_run commit || "$CLI_API" sessionChanged >/dev/null 2>&1; then
    echo "  x commit failed. Discarding what was not committed." >&2
    vyatta_cfg_run discard
    echo "  Nothing was saved. Parts of the list can be running: a restart of the router takes them back." >&2
    echo "  Pulled images, if any, were left in place." >&2
    exit 1
  fi
  COMMITTED=1
  echo "  > save"
  before="$(boot_file_state)"
  vyatta_cfg_run save
  if ! boot_file_whole; then
    # VyOS 1.4 writes over the file, so a full disk cuts it off.
    echo "  x The save failed and left the saved configuration damaged. Do not restart the router." >&2
    echo "  VyManager is running. Free some space on the disk, then type: configure, save" >&2
    exit 1
  fi
  if [ "$(boot_file_state)" = "$before" ]; then
    echo "  x The configuration is running but could not be saved. A restart undoes it." >&2
    echo "  Free some space on the disk if it is full, then type: configure, save" >&2
    exit 1
  fi
}

SELF="$0"
case "$SELF" in
  /*) ;;
  *) SELF="$(pwd)/$SELF" ;;
esac

MODE=""
for arg in "$@"; do
  case "$arg" in
    --defaults) DEFAULTS=1 ;;
    --apply|--self-test) MODE="$arg" ;;
    *) fail "Unknown option ${arg}. Usage: vbash install-vyos.sh [--defaults]" ;;
  esac
done

if [ "$MODE" = "--apply" ]; then
  CMDDIR="${VYMANAGER_INSTALL_CMDS:-}"
  # The name is set before the move, so an exit right after it finds the file.
  CMDNAME="cmds.run"
  trap cleanup EXIT
  # Once the list is under this name this process cleans up, and the asking one
  # no longer does. The list is gone when the asking process cleaned up first.
  in_cmd_dir mv -T cmds "$CMDNAME" 2>/dev/null || fail "Internal error: missing command file"
  CMDFILE="${CMDDIR}/${CMDNAME}"
  [ "$(id -g -n)" = "vyattacfg" ] || fail "Internal error: not in group vyattacfg"
  apply_config
  echo
  info "commit; save completed."
  exit 0
fi

if [ "$MODE" = "--self-test" ]; then
  u="$(build_database_url SecretPass1 172.31.255.2)"
  want="$(printf "postgresql://vymanager:%s" SecretPass1; printf "@%s:5432/vymanager" 172.31.255.2)"
  [ "$u" = "$want" ] || fail "database url mismatch"
  app="$(build_app_url 192.0.2.10 3000)"
  [ "$app" = "http://192.0.2.10:3000" ] || fail "app url mismatch"
  app6="$(build_app_url 2001:db8::1 3000)"
  [ "$app6" = "http://[2001:db8::1]:3000" ] || fail "ipv6 app url mismatch"
  picked="$(iputil pick-default 203.0.113.9 "203.0.113.9 203.0.113.1" 203.0.113.1 192.168.1.10)"
  [ "$picked" = "192.168.1.10" ] || fail "pick-default should prefer RFC1918 over public SSH"
  picked="$(iputil pick-default 192.168.7.1 "" 203.0.113.1)"
  [ "$picked" = "192.168.7.1" ] || fail "pick-default should prefer private SSH over public list"
  picked="$(iputil pick-default "" 10.0.2.15 10.0.2.15 192.168.1.1)"
  [ "$picked" = "192.168.1.1" ] || fail "pick-default should not take the address on the way to the internet"
  if iputil pick-default "" 203.0.113.5 203.0.113.5 >/dev/null; then
    fail "pick-default should not take a public address"
  fi
  if iputil pick-default "" "" 192.168.1.1 192.168.2.1 >/dev/null; then
    fail "pick-default should not guess between two private addresses"
  fi
  [ "$(iputil lan-free 192.168.1.7 192.168.0.0/22)" = "192.168.100.1/24" ] || fail "lan-free should skip networks in use"
  got="$(iputil lan-plan 192.168.1.1/24 10.0.2.0/24)"
  [ "$got" = "192.168.1.1 192.168.1.1/24 192.168.1.0/24 192.168.1.128 192.168.1.254" ] || fail "lan-plan"
  pref="$(iputil prefix-free 172.31.255.8)"
  case "$pref" in
    "172.31.255.0/24"*) fail "prefix-free should skip in-use 172.31.255.0/24" ;;
  esac
  pref6="$(iputil prefix-free fd00:7e:31:255::2)"
  case "$pref6" in
    *fd00:7e:31:255::/64*) fail "prefix-free should skip in-use ULA" ;;
  esac
  reused="$(iputil from-v4-prefix 172.31.255.0/24)"
  case "$reused" in
    "172.31.255.0/24 172.31.255.1 "*) ;;
    *) fail "from-v4-prefix" ;;
  esac
  case "$pref" in
    172.31.*) ;;
    *) fail "prefix-free output" ;;
  esac
  case "$u" in
    *SecretPass1*) ;;
    *) fail "password missing from database url" ;;
  esac
  q="$(quote_val ok-value)"
  [ "$q" = "'ok-value'" ] || fail "quote_val wrapping"
  if (quote_val "bad'value") >/dev/null 2>&1; then
    fail "quote_val should reject quotes"
  fi
  if (add_set "container network x vrf $(quote_val 'a;b')") >/dev/null 2>&1; then
    fail "add_set should stop at a value quote_val refuses"
  fi
  line="set container name vymanager-backend environment DATABASE_URL value '$(build_database_url SecretPass1 172.31.255.2)'"
  red="$(redact_set_line "$line")"
  case "$red" in
    *SecretPass1*) fail "redact leaked password" ;;
  esac
  case "$red" in
    *"<redacted>"*) ;;
    *) fail "redact missing marker" ;;
  esac
  FAMILY=1.4
  SET_CMDS=()
  add_https_rest_if_15
  add_network_gateway_if_15 172.31.255.1
  [ "${#SET_CMDS[@]}" -eq 0 ] || fail "1.4 emitted a 1.5-only path"
  FAMILY=1.5
  SET_CMDS=()
  add_https_rest_if_15
  add_network_gateway_if_15 172.31.255.1
  [ "${#SET_CMDS[@]}" -eq 2 ] || fail "1.5 missing rest or gateway"
  NAT_USED_RULES="9000 9001"
  got="$(next_free_nat_rule)"
  [ "$got" = "9002" ] || fail "next_free_nat_rule"
  got="$(DEFAULTS=1; prompt v "Web UI port" "3000" <<<"3001" >/dev/null; echo "$v")"
  [ "$got" = "3000" ] || fail "--defaults should take a default without asking"
  if (DEFAULTS=1; prompt v "IP for the web UI" </dev/null >/dev/null 2>&1); then
    fail "a required value with no answer should stop the run"
  fi
  got="$(DEFAULTS=1; prompt v "IP for the web UI" <<<"192.0.2.7" >/dev/null; echo "$v")"
  [ "$got" = "192.0.2.7" ] || fail "--defaults should still ask for a value with no default"
  got="$(DEFAULTS=0; prompt v "Web UI port" "3000" <<<"3001" >/dev/null; echo "$v")"
  [ "$got" = "3001" ] || fail "without --defaults a default should still be asked"
  make_key
  case "$SSH_PUB" in
    AAAAC3NzaC1lZDI1NTE5*) ;;
    *) fail "make_key should give an ed25519 public key" ;;
  esac
  grep -q "OPENSSH PRIVATE KEY" "${KEY_TMP}/ssh_key" || fail "make_key should give a private key"
  key_dir="$KEY_TMP"
  cleanup_key_tmp
  [ ! -e "$key_dir" ] || fail "cleanup_key_tmp should leave nothing"
  echo "self-test ok (--defaults $([ "$DEFAULTS" -eq 1 ] && echo on || echo off))"
  exit 0
fi

require_vyos
# Only a key this run hands over is this run's to delete.
unset VYMANAGER_INSTALL_HANDOFF
trap cleanup EXIT

echo
echo "  VyManager on-box installer"
echo "  SSH, HTTPS API, GraphQL, VyManager's login user, then containers."
echo "  Dest NAT publishes the UI. No firewall, source NAT, or zone-policy."
echo

HTTPS_PORT="$(https_port_now)"
RAW_IPS="$(list_host_ips)"
ROUTES="$(host_routes)"
FAMILY="$(detect_vyos_family)"
if can_set_up; then
  if [ "$WAN_IS_SET" -eq 1 ]; then
    ASK="n"
    info "Only the internet side of this router is set up (${WAN_PORT})."
  else
    ASK="y"
    info "This router has no network set up yet."
  fi
  if prompt_yn "Set up a home network on it, with VyManager on that network?" "$ASK"; then
    SETUP=1
    ask_home_network
    ROUTES="${ROUTES} ${LAN_NET}"
    # The rest has one sensible answer on such a router. It is all in the list.
    DEFAULTS=1
  fi
fi
prompt FAMILY "VyOS family (1.4 or 1.5)" "$FAMILY"
case "$FAMILY" in
  1.4|1.5) ;;
  *) fail "Family must be 1.4 or 1.5" ;;
esac

if exists_active container network "$NET_NAME"; then
  EXIST_P4="$("$CLI_API" returnActiveValues container network "$NET_NAME" prefix 2>/dev/null | tr -d "'" | tr -s '[:space:]' '\n' | grep -E '^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+/' | head -n 1 || true)"
  [ -n "$EXIST_P4" ] || fail "container network vymanager has no IPv4 prefix"
  PREFIX_LINE="$(iputil from-v4-prefix "$EXIST_P4")" || fail "Could not reuse container network prefix ${EXIST_P4}"
else
  # shellcheck disable=SC2086
  PREFIX_LINE="$(iputil prefix-free $RAW_IPS $ROUTES)" || fail "No free 172.31.x.0/24 for the container network"
fi
set -f
set -- $PREFIX_LINE
set +f
NET_PREFIX="$1"
GW_ADDR="$2"
PG_ADDR="$3"
BE_ADDR="$4"
FE_ADDR="$5"
V6_PREFIX="$6"
V6_GW="$7"
V6_BE="$8"

# shellcheck disable=SC2086
HOST_IPS="$(iputil filter-prefix "$NET_PREFIX" $RAW_IPS)"
SSH_IP="$(ssh_server_ip)"
# shellcheck disable=SC2086
UI_IP="$(iputil pick-default "${SSH_IP:-}" "$(wan_ips)" $HOST_IPS)" || UI_IP=""
if [ "$SETUP" -eq 1 ]; then
  UI_IP="$LAN_IP"
elif [ -n "$HOST_IPS" ]; then
  info "IPs on this router:"
  for ip in $HOST_IPS; do
    echo "    ${ip}  $(iface_owning_ip "$ip")"
  done
fi
if [ -n "$UI_IP" ]; then
  prompt UI_IP "IP for the web UI (bound on this address only)" "$UI_IP"
else
  prompt UI_IP "IP for the web UI (bound on this address only)"
fi
[ -n "$UI_IP" ] || fail "UI IP is required"
iputil usable "$UI_IP" || fail "Not a usable IP address"
UI_IS_V6=0
if iputil is-v6 "$UI_IP"; then
  UI_IS_V6=1
fi

DEF_UI_PORT="3000"
if [ "$HTTPS_PORT" = "$DEF_UI_PORT" ]; then
  DEF_UI_PORT=""
fi
prompt UI_PORT "Web UI port" "$DEF_UI_PORT"
case "$UI_PORT" in
  ''|*[!0-9]*) fail "UI port must be an integer" ;;
esac
if [ "$UI_PORT" -lt 1 ] || [ "$UI_PORT" -gt 65535 ]; then
  fail "UI port out of range"
fi
if [ "$UI_PORT" = "$HTTPS_PORT" ]; then
  fail "UI port ${UI_PORT} is the VyOS API port. Pick another port."
fi
if [ "$UI_PORT" = "8000" ]; then
  fail "UI port 8000 is reserved for the VyManager API websocket DNAT."
fi
if iputil is-v6 "$UI_IP"; then
  fail "Use an IPv4 address for the web UI. Dest NAT for IPv6 is not emitted."
fi

NAT_IF="$(iface_owning_ip "$UI_IP")"
if [ "$SETUP" -eq 1 ]; then
  NAT_IF="$LAN_PORT"
fi
prompt NAT_IF "Inbound interface for dest NAT" "${NAT_IF:-}"
[ -n "$NAT_IF" ] || fail "Inbound interface is required"
case "$NAT_IF" in
  *[!a-zA-Z0-9._-]*) fail "Inbound interface name is invalid" ;;
esac

load_nat_dest_rules
NAT_USED_RULES="${NAT_USED_RULES:-}"
DEF_NAT_UI="$(next_free_nat_rule)" || fail "No free dest NAT rule number in 9000-9999"
NAT_USED_RULES="${NAT_USED_RULES} ${DEF_NAT_UI}"
DEF_NAT_API="$(next_free_nat_rule)" || fail "No free dest NAT rule number in 9000-9999"
prompt NAT_RULE_UI "Dest NAT rule number for the web UI" "$DEF_NAT_UI"
prompt NAT_RULE_API "Dest NAT rule number for the API websocket (port 8000)" "$DEF_NAT_API"
case "$NAT_RULE_UI" in
  ''|*[!0-9]*) fail "NAT rule number must be an integer" ;;
esac
case "$NAT_RULE_API" in
  ''|*[!0-9]*) fail "NAT rule number must be an integer" ;;
esac
if [ "$NAT_RULE_UI" -lt 1 ] || [ "$NAT_RULE_UI" -gt 9999 ]; then
  fail "NAT rule number out of range"
fi
if [ "$NAT_RULE_API" -lt 1 ] || [ "$NAT_RULE_API" -gt 9999 ]; then
  fail "NAT rule number out of range"
fi
if [ "$NAT_RULE_UI" = "$NAT_RULE_API" ]; then
  fail "UI and API dest NAT rule numbers must differ"
fi
load_nat_dest_rules
if nat_rule_taken "$NAT_RULE_UI"; then
  fail "Dest NAT rule ${NAT_RULE_UI} already exists"
fi
if nat_rule_taken "$NAT_RULE_API"; then
  fail "Dest NAT rule ${NAT_RULE_API} already exists"
fi

APP_URL="$(build_app_url "$UI_IP" "$UI_PORT")"
LISTEN_FMT="$(iputil listen-fmt "$UI_IP" "$UI_PORT")"

PULL_VRF=""
if [ "$SETUP" -eq 1 ]; then
  if ! check_ghcr; then
    if [ "$WAN_IS_SET" -eq 1 ] || exists_active system name-server; then
      fail "Cannot reach ghcr.io. Check the settings of ${WAN_PORT} and system name-server, then run this again."
    fi
    use_lease_dns
    check_ghcr || fail "Cannot reach ghcr.io. If ${WAN_PORT} has no address yet, type: sudo dhclient ${WAN_PORT}. Then run this again."
  fi
  info "ghcr.io is reachable."
elif check_ghcr; then
  info "ghcr.io is reachable from the default routing table."
else
  warn "ghcr.io is not reachable from the default routing table."
  echo "  Existing VRFs:"
  VRFS="$(list_vrfs)"
  if [ -n "$VRFS" ]; then
    echo "$VRFS" | sed "s/^/    /"
  else
    echo "    (none in config)"
  fi
  prompt PULL_VRF "VRF to pull images (also used for the container network)"
  [ -n "$PULL_VRF" ] || fail "A VRF is required when the default table cannot reach ghcr.io"
  case "$PULL_VRF" in
    *[!a-zA-Z0-9._-]*) fail "VRF name is invalid" ;;
  esac
fi
NET_VRF="${PULL_VRF:-}"

echo
info "Open ${APP_URL} after commit."
info "The UI is reachable at ${LISTEN_FMT} via dest NAT."
info "Postgres data stays on persistent disk under ${VOL_PG}."
echo
info "No firewall, source NAT, or zone-policy is written."
echo

if [ "$SETUP" -eq 1 ]; then
  add_home_network
fi

# --- SSH: enable only if missing; never change listen-address or port. A router
# that is being set up has no firewall yet, so there it is for the home network.
if exists_active service ssh; then
  info "service ssh is already present. Leaving its listen-address and port unchanged."
  if [ "$SETUP" -eq 1 ] && ! exists_active service ssh listen-address; then
    warn "SSH also answers on the internet side (${WAN_PORT}). This router has no firewall yet."
  fi
elif [ "$SETUP" -eq 1 ]; then
  add_set "service ssh listen-address $(quote_val "$LAN_IP")"
else
  add_set "service ssh"
fi

# --- HTTPS / API / GraphQL
if exists_active service https; then
  info "service https is already present. Not changing existing listen-address or port."
else
  add_set "service https listen-address $(quote_val "$UI_IP")"
fi

if exists_active service https api graphql authentication type; then
  info "GraphQL is already present."
else
  add_set "service https api graphql"
  add_set "service https api graphql authentication type key"
fi

if [ "$FAMILY" = "1.5" ] && exists_active service https api rest; then
  info "HTTPS REST is already present."
else
  add_https_rest_if_15
fi

API_KEY=""
if exists_active service https api keys id "$KEY_ID"; then
  API_KEY="$(active_value service https api keys id "$KEY_ID" key)"
  info "Reusing existing API key id ${KEY_ID}."
else
  API_KEY="$(rand_hex 32)"
  add_set "service https api keys id ${KEY_ID} key $(quote_val "$API_KEY")"
fi
[ -n "$API_KEY" ] || fail "Could not obtain an API key"

# --- Containers
STACK_EXISTS=0
if exists_active container name vymanager-postgres \
  || exists_active container name vymanager-backend \
  || exists_active container name vymanager-frontend; then
  STACK_EXISTS=1
  warn "A vymanager-* container already exists. Not rewriting container config."
  warn "Delete those container names in configure if you want a clean reinstall."
fi

DB_PASS="$(rand_alnum 32)"
AUTH_SECRET="$(rand_hex 32)"
SSH_KEY="$(rand_hex 32)"
DB_URL="$(build_database_url "$DB_PASS" "$PG_ADDR")"

# --- VyManager's own login user: key only. The console, monitoring and
# containers pages log in as it. Adds its key to that user only.
if [ "$STACK_EXISTS" -eq 0 ]; then
  make_key
  info "Adding the login user ${SSH_USER} (key only). VyManager logs in as it for the console, monitoring and containers."
  add_set "system login user ${SSH_USER} authentication public-keys ${SSH_KEY_NAME} type ssh-ed25519"
  add_set "system login user ${SSH_USER} authentication public-keys ${SSH_KEY_NAME} key $(quote_val "$SSH_PUB")"
else
  info "Not adding the ${SSH_USER} login user on a re-run. If SSH is unavailable, set it up under Administration, This router."
fi

NET_HAS_V6=0
if [ "$STACK_EXISTS" -eq 0 ]; then
  if exists_active container network "$NET_NAME"; then
    info "Container network ${NET_NAME} already exists. Not changing VRF or IPv4 prefix."
    EXIST_PFX="$("$CLI_API" returnActiveValues container network "$NET_NAME" prefix 2>/dev/null | tr -d "'" || true)"
    if echo "$EXIST_PFX" | grep -qF "$V6_PREFIX"; then
      NET_HAS_V6=1
    elif [ "$UI_IS_V6" -eq 1 ]; then
      add_set "container network ${NET_NAME} prefix $(quote_val "$V6_PREFIX")"
      add_network_gateway_if_15 "$V6_GW"
      NET_HAS_V6=1
    fi
  else
    add_set "container network ${NET_NAME} prefix $(quote_val "$NET_PREFIX")"
    add_network_gateway_if_15 "$GW_ADDR"
    if [ "$UI_IS_V6" -eq 1 ]; then
      add_set "container network ${NET_NAME} prefix $(quote_val "$V6_PREFIX")"
      add_network_gateway_if_15 "$V6_GW"
      NET_HAS_V6=1
    fi
    if [ -n "$NET_VRF" ]; then
      add_set "container network ${NET_NAME} vrf $(quote_val "$NET_VRF")"
    fi
  fi

  add_set "container name vymanager-postgres image $(quote_val "$POSTGRES_IMAGE")"
  add_set "container name vymanager-postgres restart always"
  add_set "container name vymanager-postgres network ${NET_NAME} address $(quote_val "$PG_ADDR")"
  add_set "container name vymanager-postgres volume pgdata source $(quote_val "$VOL_PG")"
  add_set "container name vymanager-postgres volume pgdata destination '/var/lib/postgresql/data'"
  add_set "container name vymanager-postgres environment POSTGRES_USER value vymanager"
  add_set "container name vymanager-postgres environment POSTGRES_PASSWORD value $(quote_val "$DB_PASS")"
  add_set "container name vymanager-postgres environment POSTGRES_DB value vymanager"

  add_set "container name vymanager-backend image $(quote_val "$BACKEND_IMAGE")"
  add_set "container name vymanager-backend restart always"
  add_set "container name vymanager-backend network ${NET_NAME} address $(quote_val "$BE_ADDR")"
  if [ "$NET_HAS_V6" -eq 1 ]; then
    add_set "container name vymanager-backend network ${NET_NAME} address $(quote_val "$V6_BE")"
  fi
  add_set "container name vymanager-backend volume handoff source $(quote_val "$HANDOFF_DIR")"
  add_set "container name vymanager-backend volume handoff destination $(quote_val "$HANDOFF_MOUNT")"
  add_set "container name vymanager-backend environment NODE_ENV value production"
  add_set "container name vymanager-backend environment VYMANAGER_MODE value appliance"
  add_set "container name vymanager-backend environment VYMANAGER_APPLIANCE_HOST value $(quote_val "$UI_IP")"
  add_set "container name vymanager-backend environment VYMANAGER_APPLIANCE_API_KEY value $(quote_val "$API_KEY")"
  add_set "container name vymanager-backend environment VYMANAGER_APPLIANCE_VERSION value $(quote_val "$FAMILY")"
  add_set "container name vymanager-backend environment VYMANAGER_APPLIANCE_PORT value $(quote_val "$HTTPS_PORT")"
  add_set "container name vymanager-backend environment VYMANAGER_APPLIANCE_PROTOCOL value https"
  add_set "container name vymanager-backend environment VYMANAGER_APPLIANCE_SSH_KEY_FILE value $(quote_val "${HANDOFF_MOUNT}/ssh_key")"
  add_set "container name vymanager-backend environment DATABASE_URL value $(quote_val "$DB_URL")"
  add_set "container name vymanager-backend environment BETTER_AUTH_SECRET value $(quote_val "$AUTH_SECRET")"
  add_set "container name vymanager-backend environment SSH_ENCRYPTION_KEY value $(quote_val "$SSH_KEY")"
  add_set "container name vymanager-backend environment FRONTEND_URL value $(quote_val "$APP_URL")"
  add_set "container name vymanager-backend environment FRONTEND_INTERNAL_URL value $(quote_val "http://${FE_ADDR}:3000")"
  add_set "container name vymanager-backend environment TRUSTED_ORIGINS value $(quote_val "$APP_URL")"

  add_set "container name vymanager-frontend image $(quote_val "$FRONTEND_IMAGE")"
  add_set "container name vymanager-frontend restart always"
  add_set "container name vymanager-frontend network ${NET_NAME} address $(quote_val "$FE_ADDR")"
  add_set "container name vymanager-frontend environment NODE_ENV value production"
  add_set "container name vymanager-frontend environment DATABASE_URL value $(quote_val "$DB_URL")"
  add_set "container name vymanager-frontend environment BETTER_AUTH_SECRET value $(quote_val "$AUTH_SECRET")"
  add_set "container name vymanager-frontend environment BETTER_AUTH_URL value $(quote_val "$APP_URL")"
  add_set "container name vymanager-frontend environment NEXT_PUBLIC_APP_URL value $(quote_val "$APP_URL")"
  add_set "container name vymanager-frontend environment BACKEND_URL value $(quote_val "http://${BE_ADDR}:8000")"
  WS_PUBLIC="$(iputil url "$UI_IP" 8000)"
  WS_PUBLIC="ws${WS_PUBLIC#http}"
  add_set "container name vymanager-frontend environment PUBLIC_WS_URL value $(quote_val "$WS_PUBLIC")"
  add_set "container name vymanager-frontend environment TRUSTED_ORIGINS value $(quote_val "$APP_URL")"
fi

add_dest_nat "$NAT_RULE_UI" "VyManager UI" "$UI_PORT" "$FE_ADDR" 3000
add_dest_nat "$NAT_RULE_API" "VyManager API" 8000 "$BE_ADDR" 8000

echo
echo "  Proposed set commands"
echo "  ---------------------"
if [ "${#SET_CMDS[@]}" -eq 0 ]; then
  info "Nothing to set. SSH/API/containers already match."
  exit 0
fi
i=0
while [ "$i" -lt "${#SET_CMDS[@]}" ]; do
  echo "  $(redact_set_line "${SET_CMDS[$i]}")"
  i=$((i + 1))
done
echo

if ! prompt_yn "Commit this list and save?" "n"; then
  info "Aborted. No configure session was opened."
  exit 0
fi

if [ "$STACK_EXISTS" -eq 0 ]; then
  sudo mkdir -p "$VOL_PG"
  pull_image "$POSTGRES_IMAGE"
  pull_image "$BACKEND_IMAGE"
  pull_image "$FRONTEND_IMAGE"
  hand_over_key
fi

# A directory of this user's own (700): no other account can put a name in it.
# Kept as the path without links, which in_cmd_dir compares with.
CMDDIR="$(mktemp -d "${ROOT}/tmp/vymanager-install.XXXXXX")"
CMDDIR="$(cd -P -- "$CMDDIR" && pwd -P)"
CMDFILE="${CMDDIR}/${CMDNAME}"
install -m 600 /dev/null "$CMDFILE"
i=0
while [ "$i" -lt "${#SET_CMDS[@]}" ]; do
  printf "%s\n" "${SET_CMDS[$i]}" >> "$CMDFILE"
  i=$((i + 1))
done
export VYMANAGER_INSTALL_CMDS="$CMDDIR"
# From here on the router can be running a config that uses the lease's name
# servers, also when the commit or the save fails.
DNS_TAG=""

if [ "$(id -g -n)" != "vyattacfg" ]; then
  # Not exec: until the committing process has taken the command file, this
  # process is the only one that can clean up.
  HANDED_ON=1
  rc=0
  sg vyattacfg -c "\"${VBASH}\" \"${SELF}\" --apply" || rc=$?
  if in_cmd_dir test -e "$CMDNAME"; then
    fail "Could not switch to group vyattacfg. Nothing was committed."
  fi
  # It ran, and it decided whether the handed key stays. Its copy of the list is
  # still there only when it was ended by a signal it cannot catch (SIGKILL).
  in_cmd_dir rm -f "${CMDNAME}.run" || true
  [ "$rc" -eq 0 ] || exit "$rc"
else
  apply_config
fi

echo
info "VyManager containers will come up after commit (frontend migrates on start)."
if [ "$SETUP" -eq 1 ]; then
  info "Connect a computer to ${LAN_PORT}. It gets an address by itself. If not, type: restart dhcp server"
fi
info "Open ${APP_URL} and create the first local admin."
if [ "$SETUP" -eq 1 ]; then
  info "The home network has no internet yet: VyManager offers to set that up, with a firewall, after you log in."
fi
info "SSH remains the out-of-band path if the UI is unreachable."
echo
