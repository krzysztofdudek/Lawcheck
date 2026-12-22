Lawcheck prints texts that a user or a coding agent acts on: the message of an error or of a finding, a `next` step, a note, a line of a command's output, and what a hook says to an agent. Judge each such text that this file writes.

Report a text that does one of these, and nothing else:

1. It says that something is invalid, wrong, unsupported or failed, and gives no fact: neither what was found, nor what was expected, nor the cause.
2. It is about one path, key, flag, rule or value of the user's, and the reader cannot tell which one from the text or from what is printed with it.
3. It shows the reader the name of a function, a class or a variable of Lawcheck's code, a stack trace, or a whole error object.
4. It is a `next` step and gives the reader nothing to do: no command, no file to change, no question to the user, no fault to report.
5. It says "please" or "you must", or ends in an exclamation mark.

Read a text as its reader gets it:

- A `file` and a `line` passed beside a message are printed with it, so they name the thing.
- A value put into a text, as `${path}`, names what it holds. A command put into a text names the files it runs on, and so does the output that the text says follows.
- An error that brings no `next` gets the step of its code from another file. A missing `next` is no finding.
- A `next` step may offer two ways out.
- A text passed in from another file, git or the system is not written here. A piece that a caller puts into its own sentence, such as `is empty`, is not a whole text.
- The reason in a `why`, a prompt for a reviewer model, a comment, and an `Error` thrown for a mistake in Lawcheck's own code are not such texts.

A file that writes no such text keeps the rule. Give one finding per text, at its line. Quote the text and give the number of the point it breaks.
