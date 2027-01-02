#!/usr/bin/env bash
# Runs a real OpenSSH server for the tests, on a loopback port and with a temporary account.
#
# Usage: sudo run.sh [--port PORT] [--option 'Keyword value']... [--host-key TYPE]... [--questions yes|locked] [--authorized-key LINE]...
#
# Prints one line once the server answers:   ready PORT USER PASSWORD
# The server's own log goes to stderr.
# Runs until its input closes, then removes the account, the keys and the processes. So
# nothing is left behind when the test that started it crashes.
#
# --option goes at the top of sshd_config, where the first value of a keyword wins.
# --questions makes the server ask for a device (phone), a code (246810) and the password, and take nothing else.
#   The value locked makes it refuse without a question.
# --host-key is a type for ssh-keygen. The default is ed25519.
# --authorized-key is a line for the account's authorized_keys.
set -euo pipefail

port=''
options=()
host_keys=()
questions=''
authorized_keys=()
while (($#)); do
  case $1 in
    --port) port=$2 ;;
    --option) options+=("$2") ;;
    --host-key) host_keys+=("$2") ;;
    --questions) questions=$2 ;;
    --authorized-key) authorized_keys+=("$2") ;;
    *) echo "Unknown argument: $1" >&2; exit 2 ;;
  esac
  shift 2
done
((${#host_keys[@]})) || host_keys=(ed25519)

user="thirl-$(od -An -N4 -tx4 /dev/urandom | tr -d ' ')"
password="$(od -An -N12 -tx1 /dev/urandom | tr -d ' \n')"
folder="$(mktemp -d)"
server=''
chosen=''

# Shows how far it came, when a test gives up on it.
step() { echo "run.sh: $1" >&2; }

cleanup() {
  trap - EXIT
  if [[ -n $server ]]; then
    # Its children too. A connection that has not signed in outlives the server.
    pkill -KILL -f "^sshd-(session|auth): $user" 2>/dev/null || true
    kill "$server" 2>/dev/null || true
  fi
  pkill -KILL -u "$user" 2>/dev/null || true
  # userdel refuses while a process of the user is still ending.
  for _ in {1..20}; do
    flock /var/lock/thirl-tests userdel --remove "$user" 2>/dev/null
    id "$user" &>/dev/null || break
    sleep 0.1
  done
  rm -rf "$folder" "/etc/pam.d/$user" ${chosen:+"/var/lock/thirl-tests-$chosen"}
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP

# Together in one command, because every server waits here for its turn. From an empty template,
# because /etc/skel holds large tools on GitHub's machines.
step 'making the account'
mkdir "$folder/skel"
flock /var/lock/thirl-tests useradd --create-home --skel "$folder/skel" --shell /bin/bash \
  --password "$(openssl passwd -6 -stdin <<<"$password")" "$user"
step 'making the keys'
# A quiet home and a plain prompt make the output predictable.
touch "/home/$user/.hushlogin"
echo "PS1='ready> '; unset PROMPT_COMMAND" >"/home/$user/.bashrc"
echo '. ~/.bashrc' >"/home/$user/.bash_profile"

if ((${#authorized_keys[@]})); then
  mkdir "/home/$user/.ssh"
  printf '%s\n' "${authorized_keys[@]}" >"/home/$user/.ssh/authorized_keys"
  chown -R "$user:" "/home/$user/.ssh"
fi

if [[ -n $questions ]]; then
  source="${BASH_SOURCE[0]%/*}/pam_questions.c"
  gcc -Wall -Wextra -Werror -shared -fPIC -o "$folder/pam_questions.so" "$source"
  cat >"/etc/pam.d/$user" <<EOF
auth requisite $folder/pam_questions.so $questions
auth required pam_unix.so nodelay
account required pam_permit.so
session required pam_permit.so
EOF
  options+=('UsePAM yes' "PAMServiceName $user" 'KbdInteractiveAuthentication yes' 'PasswordAuthentication no')
fi

{
  ((${#options[@]})) && printf '%s\n' "${options[@]}"
  for type in "${host_keys[@]}"; do
    ssh-keygen -q -t "$type" -N '' -f "$folder/$type"
    echo "HostKey $folder/$type"
  done
  echo "ListenAddress 127.0.0.1"
  echo "ListenAddress ::1"
  echo "PidFile none"
  echo "LogLevel DEBUG1"
  echo "AllowUsers $user"
  echo "PasswordAuthentication yes"
  echo "KbdInteractiveAuthentication no"
  echo "UsePAM no"
  echo "PrintMotd no"
  echo "StrictModes no"
  # The tests open many connections at once. In full, because "MaxStartups 100" alone leaves the default in
  # place, which drops connections at random from the tenth that has not signed in.
  echo "MaxStartups 1000:100:1000"
  # The tests drop many connections before signing in, all from one address.
  echo "PerSourcePenalties no"
} >"$folder/sshd_config"

mkdir -p /run/sshd
# A port that a test asks for can still be closing.
patience=$([[ -n $port ]] && echo 10 || echo 0)
answers() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

for _ in {1..20}; do
  chosen="${port:-$((20000 + RANDOM % 12000))}"
  step "trying port $chosen"
  # Held until the script ends, so that two servers never answer for each other.
  exec 9>"/var/lock/thirl-tests-$chosen"
  flock --timeout "$patience" 9 || continue
  if ! answers "$chosen"; then
    /usr/sbin/sshd -D -e -p "$chosen" -f "$folder/sshd_config" </dev/null 9>&- &
    server=$!
    for _ in {1..50}; do
      kill -0 "$server" 2>/dev/null || break
      if answers "$chosen"; then
        echo "ready $chosen $user $password"
        cat >/dev/null # Wait for the input to close.
        exit 0
      fi
      sleep 0.05
    done
  fi
done
echo 'sshd did not start' >&2
exit 1
