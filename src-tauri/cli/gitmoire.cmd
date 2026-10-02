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
:wizard_loop
if "%~1"=="" goto wizard_run
if /I "%~1"=="-h" goto help
if /I "%~1"=="--help" goto help
if /I "%~1"=="--gui" (
  set "WGUI=1"
  shift
  goto wizard_loop
)
if defined WPATH (
  echo gitmoire: %VERB%: too many arguments 1>&2
  exit /b 1
)
set "WPATH=%~1"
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
  "%EXE%" _wizard "%VERB%" "%WPATH%"
) else (
  "%EXE%" _wizard "%VERB%" "%CD%"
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

:help
echo Usage:
echo   gitmoire                            Open the current directory
echo   gitmoire open [path]                Open the provided path
echo   gitmoire clone [-b branch] ^<url^>    Clone the repository by url or owner/repo
echo                                        ^(ex torvalds/linux^), optionally checking out
echo                                        the branch
echo   gitmoire commit [path]              Stage chosen files and create a commit
echo   gitmoire yolo [path]                Amend staged changes into HEAD, skipping hooks
echo   gitmoire discard [path]             Discard all working copy changes after confirm
echo   gitmoire cleanup [path]             Delete merged branches via a terminal picker
echo   gitmoire worktree ^<command^> [args]  Manage linked worktrees ^(list, add, remove, prune, enter^)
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
echo   gitmoire commit [path]              Stage chosen files and create a commit
echo   gitmoire yolo [path]                Amend staged changes into HEAD, skipping hooks
echo   gitmoire discard [path]             Discard all working copy changes after confirm
echo   gitmoire cleanup [path]             Delete merged branches via a terminal picker
echo   gitmoire worktree ^<command^> [args]  Manage linked worktrees ^(list, add, remove, prune, enter^)
echo.
echo gitmo is a short alias for gitmoire
exit /b 1
