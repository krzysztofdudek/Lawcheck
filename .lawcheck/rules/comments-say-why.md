A comment in this file must say something the code cannot say.

A comment keeps the rule when it gives one of these:

- a constraint from outside the code: how an operating system, a runtime, a protocol or another program behaves;
- a reason or a trap: why the code does this, why it may leave something out, or why the simpler form is wrong here;
- where a value comes from: a measurement, a specification, a version;
- what a declared thing means: the comment on a type, a field, a parameter, a constant or a function says what it holds, counts, returns or promises, such as what null stands for, and holds at least one fact that its name and its type do not.

Report a comment that:

- says in words what the statements beside it do;
- stands on a declared thing and only repeats its name or its type, such as "The path." above `path: string`;
- tells the history of the code: what it was before, what was changed, added or removed;
- names a task, a ticket, a review, a person, or a part of a specification by its number, and says nothing else;
- is a heading for a block of code, or marks a region;
- is code that was commented out;
- is a TODO, a FIXME or a note to come back later.

Not a violation:

- a file with no comment;
- a line a tool reads: `#!`, `// @ts-expect-error`, a `lawcheck-waive` line;
- text inside a string or a template literal, which is no comment;
- a comment that none of the kinds to report clearly fits.

Give one finding per comment, at the comment's first line. Start the message with the comment's first words in quotes, then say which of the kinds to report it is.
