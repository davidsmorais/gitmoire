@echo off
REM gitmoire-cli
setlocal EnableExtensions
set "EXE=@APP@"
if "%~1"=="" goto open_cwd
if /I "%~1"=="-h" goto help
if /I "%~1"=="--help" goto help
if /I "%~1"=="help" goto help
if /I "%~1"=="open" goto open_cmd
if /I "%~1"=="clone" goto clone_cmd
if /I "%~1"=="commit" goto wizard
if /I "%~1"=="yolo" goto wizard
if /I "%~1"=="discard" goto wizard
if /I "%~1"=="cleanup" goto wizard
if /I "%~1"=="worktree" goto wizard_worktree
if /I "%~1"=="agent" goto agent_cmd
if not exist "%~1" (
  echo gitmoire: %~1: no such file or directory 1>&2
  exit /b 1
)
start "" "%EXE%" --open "%~f1"
exit /b 0

:open_cwd
start "" "%EXE%" --open "%CD%"
exit /b 0

:open_cmd
if "%~2"=="" goto open_cwd
if /I "%~2"=="-h" goto help
if /I "%~2"=="--help" goto help
if not exist "%~2" (
  echo gitmoire: %~2: no such file or directory 1>&2
  exit /b 1
)
start "" "%EXE%" --open "%~f2"
exit /b 0

:clone_cmd
shift
set "BRANCH="
set "URL="
:clone_loop
if "%~1"=="" goto clone_run
if /I "%~1"=="-h" goto help
if /I "%~1"=="--help" goto help
if /I "%~1"=="-b" goto clone_branch
if /I "%~1"=="--branch" goto clone_branch
set "URL=%~1"
shift
goto clone_loop

:clone_branch
if "%~2"=="" (
  echo gitmoire: clone: missing branch after %~1 1>&2
  exit /b 1
)
set "BRANCH=%~2"
shift
shift
goto clone_loop

:clone_run
if "%URL%"=="" (
  echo gitmoire: clone: missing url or owner/repo 1>&2
  goto help_err
)
if "%BRANCH%"=="" (
  start "" "%EXE%" --clone "%URL%" --into "%CD%"
) else (
  start "" "%EXE%" --clone "%URL%" --into "%CD%" --branch "%BRANCH%"
)
exit /b 0

:wizard
set "VERB=%~1"
shift
set "WPATH="
set "WGUI="
set "WPREFIX="
set "WHAS_PREFIX="
set "WNO_PREFIX="
set "WDRY="
set "WFORCE="
set "WSTAGED="
set "WUNSTAGED="
set "WMERGED="
set "WREMOTE="
:wizard_loop
if "%~1"=="" goto wizard_run
if /I "%~1"=="-h" goto help
if /I "%~1"=="--help" goto help
if /I "%~1"=="--gui" (
  set "WGUI=1"
  shift
  goto wizard_loop
)
if /I "%~1"=="--prefix" goto wizard_prefix
if /I "%~1"=="--no-prefix" goto wizard_noprefix
if /I "%~1"=="--dry-run" goto wizard_dry
if /I "%~1"=="--force" goto wizard_force
if /I "%~1"=="--staged-only" goto wizard_staged
if /I "%~1"=="--unstaged-only" goto wizard_unstaged
if /I "%~1"=="--merged-only" goto wizard_merged
if /I "%~1"=="--include-remote" goto wizard_remote
set "WARG=%~1"
if "%WARG:~0,1%"=="-" (
  echo gitmoire: %VERB%: unknown option: %~1 1>&2
  exit /b 1
)
if defined WPATH (
  echo gitmoire: %VERB%: too many arguments 1>&2
  exit /b 1
)
set "WPATH=%~1"
shift
goto wizard_loop

:wizard_prefix
if /I not "%VERB%"=="commit" (
  echo gitmoire: %VERB%: unknown option: --prefix 1>&2
  exit /b 1
)
if "%~2"=="" (
  echo gitmoire: %VERB%: missing value after --prefix 1>&2
  exit /b 1
)
set "WPREFIX=%~2"
set "WHAS_PREFIX=1"
shift
shift
goto wizard_loop

:wizard_noprefix
if /I not "%VERB%"=="commit" (
  echo gitmoire: %VERB%: unknown option: --no-prefix 1>&2
  exit /b 1
)
set "WNO_PREFIX=--no-prefix"
shift
goto wizard_loop

:wizard_dry
if /I "%VERB%"=="commit" goto wizard_dry_ok
if /I "%VERB%"=="yolo" goto wizard_dry_ok
if /I "%VERB%"=="discard" goto wizard_dry_ok
if /I not "%VERB%"=="cleanup" (
  echo gitmoire: %VERB%: unknown option: --dry-run 1>&2
  exit /b 1
)
:wizard_dry_ok
set "WDRY=--dry-run"
shift
goto wizard_loop

:wizard_force
if /I "%VERB%"=="yolo" goto wizard_force_ok
if /I "%VERB%"=="discard" goto wizard_force_ok
if /I not "%VERB%"=="cleanup" (
  echo gitmoire: %VERB%: unknown option: --force 1>&2
  exit /b 1
)
:wizard_force_ok
set "WFORCE=--force"
shift
goto wizard_loop

:wizard_staged
if /I not "%VERB%"=="discard" (
  echo gitmoire: %VERB%: unknown option: --staged-only 1>&2
  exit /b 1
)
set "WSTAGED=--staged-only"
shift
goto wizard_loop

:wizard_unstaged
if /I not "%VERB%"=="discard" (
  echo gitmoire: %VERB%: unknown option: --unstaged-only 1>&2
  exit /b 1
)
set "WUNSTAGED=--unstaged-only"
shift
goto wizard_loop

:wizard_merged
if /I not "%VERB%"=="cleanup" (
  echo gitmoire: %VERB%: unknown option: --merged-only 1>&2
  exit /b 1
)
set "WMERGED=--merged-only"
shift
goto wizard_loop

:wizard_remote
if /I not "%VERB%"=="cleanup" (
  echo gitmoire: %VERB%: unknown option: --include-remote 1>&2
  exit /b 1
)
set "WREMOTE=--include-remote"
shift
goto wizard_loop

:wizard_run
if defined WGUI (
  if defined WPATH (
    if not exist "%WPATH%" (
      echo gitmoire: %WPATH%: no such file or directory 1>&2
      exit /b 1
    )
    start "" "%EXE%" --open "%WPATH%"
  ) else (
    start "" "%EXE%" --open "%CD%"
  )
  exit /b 0
)
if defined WPATH (
  if not exist "%WPATH%" (
    echo gitmoire: %WPATH%: no such file or directory 1>&2
    exit /b 1
  )
  set "WABS=%WPATH%"
) else (
  set "WABS=%CD%"
)
if defined WHAS_PREFIX (
  "%EXE%" _wizard "%VERB%" "%WABS%" %WDRY% %WFORCE% %WSTAGED% %WUNSTAGED% %WMERGED% %WREMOTE% %WNO_PREFIX% --prefix "%WPREFIX%"
) else (
  "%EXE%" _wizard "%VERB%" "%WABS%" %WDRY% %WFORCE% %WSTAGED% %WUNSTAGED% %WMERGED% %WREMOTE% %WNO_PREFIX%
)
exit /b %ERRORLEVEL%

:wizard_worktree
shift
set "FWD="
:wizard_wt_loop
if "%~1"=="" goto wizard_wt_run
if /I "%~1"=="-h" goto help
if /I "%~1"=="--help" goto help
if /I "%~1"=="--gui" (
  start "" "%EXE%" --open "%CD%"
  exit /b 0
)
set "FWD=%FWD% "%~1""
shift
goto wizard_wt_loop

:wizard_wt_run
"%EXE%" _wizard worktree%FWD%
exit /b %ERRORLEVEL%

:agent_cmd
shift
set "AGENT_REST="
:agent_loop
if "%~1"=="" goto agent_run
set AGENT_REST=%AGENT_REST% %1
shift
goto agent_loop

:agent_run
"%EXE%" _agent%AGENT_REST%
exit /b %ERRORLEVEL%

:help
echo Usage:
echo   gitmoire                            Open the current directory
echo   gitmoire open [path]                Open the provided path
echo   gitmoire clone [-b branch] ^<url^>    Clone the repository by url or owner/repo
echo                                        ^(ex torvalds/linux^), optionally checking out
echo                                        the branch
echo   gitmoire commit [options] [path]  Stage chosen files and create a commit
echo                                     --prefix ^<value^>  Apply a prefix verbatim, skipping the picker
echo                                     --no-prefix       Skip the prefix picker
echo                                     --dry-run         Show what would happen without changing anything
echo   gitmoire yolo [options] [path]      Amend staged changes into HEAD, skipping hooks
echo                                     --force           Bypass upstream-ahead block after confirm
echo                                     --dry-run         Show what would happen without changing anything
echo   gitmoire discard [options] [path]   Discard working copy changes after confirm
echo                                     --staged-only   Discard staged changes only
echo                                     --unstaged-only Discard unstaged changes only
echo                                     --dry-run       Show what would happen without changing anything
echo                                     --force         Still confirms; never discards silently
echo   gitmoire cleanup [options] [path]  Delete merged branches via a terminal picker
echo                                     --merged-only   Batch-delete merged locals after confirm
echo                                     --include-remote  Include remote branches ^(always per-branch confirm^)
echo                                     --dry-run       Show what would happen without changing anything
echo                                     --force         Allow unmerged deletes, still with per-branch confirm
echo   gitmoire worktree ^<command^> [args]  Manage linked worktrees ^(list, add, remove, prune, enter^)
echo   gitmoire agent ^<command^> [args]     Orchestrate agents ^(start, notify, inbox, wait, plan, status^)
echo.
echo gitmo is a short alias for gitmoire
exit /b 0

:help_err
echo Usage:
echo   gitmoire                            Open the current directory
echo   gitmoire open [path]                Open the provided path
echo   gitmoire clone [-b branch] ^<url^>    Clone the repository by url or owner/repo
echo                                        ^(ex torvalds/linux^), optionally checking out
echo                                        the branch
echo   gitmoire commit [options] [path]  Stage chosen files and create a commit
echo                                     --prefix ^<value^>  Apply a prefix verbatim, skipping the picker
echo                                     --no-prefix       Skip the prefix picker
echo                                     --dry-run         Show what would happen without changing anything
echo   gitmoire yolo [options] [path]      Amend staged changes into HEAD, skipping hooks
echo                                     --force           Bypass upstream-ahead block after confirm
echo                                     --dry-run         Show what would happen without changing anything
echo   gitmoire discard [options] [path]   Discard working copy changes after confirm
echo                                     --staged-only   Discard staged changes only
echo                                     --unstaged-only Discard unstaged changes only
echo                                     --dry-run       Show what would happen without changing anything
echo                                     --force         Still confirms; never discards silently
echo   gitmoire cleanup [options] [path]  Delete merged branches via a terminal picker
echo                                     --merged-only   Batch-delete merged locals after confirm
echo                                     --include-remote  Include remote branches ^(always per-branch confirm^)
echo                                     --dry-run       Show what would happen without changing anything
echo                                     --force         Allow unmerged deletes, still with per-branch confirm
echo   gitmoire worktree ^<command^> [args]  Manage linked worktrees ^(list, add, remove, prune, enter^)
echo   gitmoire agent ^<command^> [args]     Orchestrate agents ^(start, notify, inbox, wait, plan, status^)
echo.
echo gitmo is a short alias for gitmoire
exit /b 1
