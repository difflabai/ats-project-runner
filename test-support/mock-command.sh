#!/bin/sh
# Log each command and its arguments with NUL separators, including multiline prompts.
command=${0##*/}
if [ "$1" = '--actor-type' ]; then shift 6; fi
printf '%s\0' "$command" "$@" '' >> calls
if [ "$1" = '--version' ]; then echo fixture; exit 0; fi

case "$command" in
  ats)
    case "$1" in
      list)
        if [ "$3" = unavailable ]; then exit 1; fi
        case "$9" in
          0) page=$PAGE_0 ;;
          50) page=$PAGE_50 ;;
          100) page=$PAGE_100 ;;
        esac
        if [ -z "$page" ]; then exit 1; fi
        printf '%s\n' "$page"
        ;;
      watch)
        printf '%s\n' "$WATCH_EVENTS"
        read -r stop
        ;;
      get)
        if [ "$FAIL" = get ]; then exit 1; fi
        case "$2" in
          40) echo '{"id":40,"channel":"other","status":"pending"}' ;;
          41) echo '{"id":41,"channel":"demo-tasks","status":"completed"}' ;;
          42) echo '{"id":42,"channel":"demo-tasks","title":"Fix typo","status":"pending"}' ;;
          *) exit 1 ;;
        esac
        ;;
      create) echo '{"id":77}' ;;
      claim|complete) if [ "$FAIL" = "$1" ]; then exit 1; fi ;;
    esac
    ;;
  git)
    case "$1" in
      symbolic-ref) echo 'refs/remotes/origin/main' ;;
      status) if [ -z "$NO_CHANGES" ]; then echo ' M file.txt'; fi ;;
      push) if [ "$FAIL" = push ]; then exit 1; fi ;;
    esac
    ;;
  claude)
    while IFS= read -r line; do :; done
    if [ "$FAIL" = claude ]; then exit 1; fi
    ;;
  gh)
    if [ "$FAIL" = pr ]; then echo 'pull request creation failed' >&2; exit 1; fi
    if [ "$FAIL" = malformed ]; then echo "no URL"; exit 0; fi
    if [ "$FAIL" != empty ]; then echo 'https://github.com/example/demo/pull/9'; fi
    ;;
esac
