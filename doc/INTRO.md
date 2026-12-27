# ATS Project Runner

ATS Project Runner turns a task in DiffLab’s Agent Task Service (ATS) into a
pull request for human review. It handles the repetitive work around Claude
Code, from copying a task description into a prompt to pushing a branch and
recording the pull request URL. A reviewer can start with the proposed change
and the original request side by side.

## Why each attempt gets a copy

Suppose you post a task to the `storefront` channel asking for a fix to the
checkout form. The runner finds the repository mapped to that channel. It
reads the task and creates a copy on `storefront:run-1`. Only the copy gets
claimed, renewed, and marked complete or failed. The original stays pending
so you can decide whether the change solves the problem.

A second attempt gets its own copy on `storefront:run-2` and a fresh branch.
It can use the first attempt’s results as context. You can compare the
proposals and trace each result back to the same request. The watcher
listens to the base channel, so creating a copy never starts another run.

## What happens on a branch

The runner starts from the repository’s default branch and gives Claude Code
the task title and description. A small edit may take one pass. For a larger
change, later passes give Claude a chance to review the diff, run tests and
fix problems. It can signal `TASK_COMPLETE` before the iteration limit.

Claude makes the implementation decisions. The runner manages the task lease
and Git operations. If there are changes, it commits and pushes them, then
opens a pull request referencing the original task ID. A run can finish
without a pull request if the working tree is unchanged.

## Where it fits

Like ada-dispatch, song-creator and review-responder, the runner works on
designated ATS channels. You can run a single task by ID or watch several
project channels in one process. The watcher processes tasks in order so
two jobs in that process never edit the same checkout at once.

See the README for [commands](../README.md#modes) and
[project configuration](../README.md#config).
