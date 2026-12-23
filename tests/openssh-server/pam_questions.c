/*
 * A PAM module for the tests. It explains itself, asks for a name that may show, and then for a code that
 * may not. The modules of the system can ask for a password only. run.sh compiles it.
 *
 * With the argument "locked" it refuses without a question, as for an account that is locked.
 *
 * It declares what it uses of PAM itself, so that the tests do not need PAM's development package.
 */
#include <stdlib.h>
#include <string.h>

struct pam_message { int style; const char *text; };
struct pam_response { char *text; int code; };
struct pam_conv {
  int (*ask)(int count, const struct pam_message **messages, struct pam_response **answers, void *data);
  void *data;
};
int pam_get_item(const void *pam, int item, const void **value);

enum { SUCCESS = 0, AUTH_ERROR = 7, CONVERSATION = 5, HIDDEN = 1, VISIBLE = 2, INFO = 4 };

static char *ask(void *pam, int style, const char *text) {
  const struct pam_message message = {style, text};
  const struct pam_message *messages = &message;
  struct pam_response *answer = NULL;
  const void *item = NULL;
  if (pam_get_item(pam, CONVERSATION, &item) != SUCCESS || !item) return NULL;
  const struct pam_conv *conversation = item;
  if (conversation->ask(1, &messages, &answer, conversation->data) != SUCCESS || !answer) return NULL;
  char *result = answer->text;
  free(answer);
  return result;
}

int pam_sm_authenticate(void *pam, int flags, int count, const char **arguments) {
  (void)flags;
  if (count > 0 && !strcmp(arguments[0], "locked")) {
    free(ask(pam, INFO, "This account is locked."));
    return AUTH_ERROR;
  }
  free(ask(pam, INFO, "Use the code from your app."));
  char *name = ask(pam, VISIBLE, "Name of your device: ");
  char *code = ask(pam, HIDDEN, "Code: ");
  int right = name && code && !strcmp(name, "phone") && !strcmp(code, "246810");
  free(name);
  free(code);
  return right ? SUCCESS : AUTH_ERROR;
}

int pam_sm_setcred(void *pam, int flags, int count, const char **arguments) {
  (void)pam, (void)flags, (void)count, (void)arguments;
  return SUCCESS;
}
