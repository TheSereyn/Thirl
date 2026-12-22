# Stack

## Confirm the stack

Check whether a language layer already set the stack: `AGENTS.md` then has a stack section after the shared ones (for example `## .NET`), and `.devcontainer/Dockerfile` is that stack's image.

- **The stack is set:** confirm it with the user, and ask only what they already know they will add to it (database, cloud, identity provider, front-end choices). Leave unknowns out rather than guessing.
- **No stack is set:** ask which languages the project will use, and anything else they already know (database, cloud, front-end). The project's language setup is a later step of this skill where the template has one; otherwise, record what the user says.

## Build and test commands

The **Build and test** section of `AGENTS.md` says where the commands come from. If the stack section lists them, leave it. If not, ask the user for the build, test and dependency audit commands (or propose the stack's standard ones), and add them to that section as a `bash` block.

## Record it

Update the **Project profile** section of `AGENTS.md`: replace "Stack: not recorded yet." with the stack.

Done when the stack line in the Project profile is filled and `AGENTS.md` names a build and a test command.
