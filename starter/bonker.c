/* What `bonker` starts on Linux and macOS. The browser and all the work live in a process that is already
 * running, so a command only has to say what was typed and print the answer. Node needs 40 ms to start for
 * that and this needs one. Whatever doesn't go to an open page is Node's: it gets the same words, untouched.
 * `src/agent/remote.ts` is the same thing in TypeScript, and the two have to agree on the name of a session
 * and on what goes over the socket. */
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <sys/wait.h>
#include <unistd.h>
#ifdef __APPLE__
#include <mach-o/dyld.h>
#endif

/* These have no open page to talk to, or do more than one thing. */
static const char *const elsewhere[] = {"test", "run", "help", "mcp", "doctor", "trace", "flaky", "servers", "sessions", "do", "proof", NULL};

static int starts(const char *text, const char *with) { return !strncmp(text, with, strlen(with)); }

/* Becomes Node with what was typed after the words in `first`. `<package>/bin/bonker` and
 * `<package>/starter/<system>` are both one folder down, so the program itself is found either way. */
static void become(char *const *first, char **argv) {
  char here[PATH_MAX], real[PATH_MAX], entry[PATH_MAX + 16];
#ifdef __APPLE__
  uint32_t size = sizeof here;
  if (_NSGetExecutablePath(here, &size)) *here = 0;
#else
  ssize_t size = readlink("/proc/self/exe", here, sizeof here - 1);
  here[size < 0 ? 0 : size] = 0;
#endif
  if (!realpath(here, real)) { fputs("bonker can't find its own files\n", stderr); _exit(1); }
  for (int up = 0; up < 2; up++) { char *slash = strrchr(real, '/'); if (slash) *slash = 0; }
  snprintf(entry, sizeof entry, "%s/dist/cli.js", real);
  int count = 0, at = 0;
  while (argv[count]) count++;
  char **words = calloc(count + 5, sizeof *words);
  if (!words) _exit(1);
  words[at++] = "node";
  words[at++] = entry;
  while (*first) words[at++] = *first++;
  for (int i = 1; i < count; i++) words[at++] = argv[i];
  execvp("node", words);
  fprintf(stderr, "bonker needs Node, and starting it failed: %s\n", strerror(errno));
  _exit(127);
}
static void node(char **argv) { become((char *const[]){NULL}, argv); }

/* Starts the process that keeps the browser, and waits until it listens. It gets nothing of ours to hold on
 * to, or whoever waits for this command's output to end would wait for the browser too. */
static int begin(char *session, char **argv) {
  int ready[2];
  if (pipe(ready)) return 0;
  pid_t child = fork();
  if (child < 0) return 0;
  if (!child) {
    const char *home = getenv("HOME");
    int nothing = open("/dev/null", O_RDWR);
    setsid();
    if (!home || chdir(home)) (void)!chdir("/");
    dup2(ready[1], STDOUT_FILENO);
    dup2(nothing, STDIN_FILENO);
    dup2(nothing, STDERR_FILENO);
    for (int i = 3; i < 1024; i++) close(i);
    become((char *const[]){"__serve", session, NULL}, argv);
  }
  close(ready[1]);
  char word;
  ssize_t got;
  while ((got = read(ready[0], &word, 1)) < 0 && errno == EINTR);
  close(ready[0]);
  return got == 1;
}

/* Which conversation a command belongs to: the one that was named, the agent's own, or else the folder's. */
static int name(char *out, size_t size, const char *given, const char *cwd) {
  const char *plain = given ? given : getenv("BONKER_SESSION");
  if (plain) {
    size_t length = strlen(plain);
    if (!length || length > 60 || strspn(plain, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_.-") != length) return 0;
    return snprintf(out, size, "%s", plain) < (int)size;
  }
  const char *from = getenv("CLAUDE_CODE_SESSION_ID");
  if (!from) from = getenv("CODEX_SESSION_ID");
  if (!from) from = getenv("T3CODE_THREAD_ID");
  if (!from) from = cwd;
  uint64_t hash = 0xcbf29ce484222325u;
  for (; *from; from++) hash = (hash ^ (unsigned char)*from) * 0x100000001b3u;
  return snprintf(out, size, "%016llx", (unsigned long long)hash) < (int)size;
}

static int reach(const char *session) {
  struct sockaddr_un to = {.sun_family = AF_UNIX};
  const char *folder = getenv("XDG_RUNTIME_DIR"), *home = getenv("HOME");
  int length;
  if (folder && *folder) length = snprintf(to.sun_path, sizeof to.sun_path, "%s/bonker/%s.socket", folder, session);
  else if (home && *home) length = snprintf(to.sun_path, sizeof to.sun_path, "%s/.cache/bonker/sessions/%s.socket", home, session);
  else return errno = EINVAL, -1;
  if (length >= (int)sizeof to.sun_path) return errno = ENAMETOOLONG, -1;
  int socket_ = socket(AF_UNIX, SOCK_STREAM, 0);
  if (socket_ < 0 || !connect(socket_, (struct sockaddr *)&to, sizeof to)) return socket_;
  int why = errno;
  close(socket_);
  return errno = why, -1;
}

static int push(int to, const char *text, size_t left) {
  while (left) {
    ssize_t wrote = write(to, text, left);
    if (wrote < 0 && errno == EINTR) continue;
    if (wrote <= 0) return 0;
    text += wrote;
    left -= wrote;
  }
  return 1;
}

int main(int argc, char **argv) {
  if (argc < 2 || *argv[1] == '-' || starts(argv[1], "__")) node(argv);
  for (int i = 0; elsewhere[i]; i++) if (!strcmp(argv[1], elsewhere[i])) node(argv);
  const char *given = NULL;
  for (int i = 1; i < argc; i++) if (!strcmp(argv[i], "--help")) node(argv);
  for (int i = 1; i < argc && strcmp(argv[i], "--"); i++) {
    if (!strcmp(argv[i], "--on") || starts(argv[i], "--on=")) node(argv);
    if (starts(argv[i], "--session=")) given = argv[i] + 10;
    else if (!strcmp(argv[i], "--session")) { if (i + 1 == argc) node(argv); given = argv[++i]; }
  }
  char cwd[PATH_MAX], session[80];
  if (!getcwd(cwd, sizeof cwd) || !name(session, sizeof session, given, cwd)) node(argv);
  int line = reach(session);
  if (line < 0) {
    if (errno != ENOENT && errno != ECONNREFUSED) node(argv);
    if (strcmp(argv[1], "open")) { fputs("No page is open. Start with: bonker open <url>\n", stderr); return 1; }
    /* When it doesn't start, Node tries once more and says why. */
    if (!begin(session, argv) || (line = reach(session)) < 0) node(argv);
  }
  signal(SIGPIPE, SIG_IGN);
  /* How many words, the folder, and then the words. Each ends with a zero byte, which no word can hold. */
  char count[16];
  int sent = push(line, count, snprintf(count, sizeof count, "%d", argc - 1) + 1) && push(line, cwd, strlen(cwd) + 1);
  for (int i = 1; sent && i < argc; i++) sent = push(line, argv[i], strlen(argv[i]) + 1);
  /* The answer starts with 0 when it worked and 1 when it didn't, the rest is for reading, and a zero byte ends it.
   * Waiting for the other side to hang up isn't enough: about one time in 100 a Mac doesn't pass that on. */
  char part[1 << 16];
  int to = 0, code = 1;
  for (;;) {
    ssize_t got = read(line, part, sizeof part);
    if (got < 0 && errno == EINTR) continue;
    if (got <= 0) break;
    const char *text = part;
    int whole = !part[got - 1];
    if (!to) { code = *text++ != '0'; to = code ? STDERR_FILENO : STDOUT_FILENO; got--; }
    if (!push(to, text, got - whole)) return 1;
    if (whole) return code;
  }
  if (!to) fputs("The session ended before it answered\n", stderr);
  return code;
}
