// The program in the top folder of a release. Starts the one in the folder app, which is Electron with our files, with the same options.
//
// That one uses it for a second job: with --keep <process> <program> <options> it runs a program that ends together with the process of
// that number, however that ends. Otherwise the fleet would fly on unseen after a crash of the window or the end of the desktop session.
#ifdef _WIN32

#include <windows.h>

#include <cwchar>
#include <string>

static int keep(PWSTR options)
{
  PWSTR line = nullptr;
  const HANDLE parent = OpenProcess(SYNCHRONIZE, FALSE, std::wcstoul(options, &line, 10));
  // Whatever is in the job, also what the program starts itself, ends when the last handle to it closes, which is when we end.
  const HANDLE job = CreateJobObjectW(nullptr, nullptr);
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits {};
  limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
  if (!parent || !job || !SetInformationJobObject(job, JobObjectExtendedLimitInformation, &limits, sizeof(limits)))
  {
    return 1;
  }
  STARTUPINFOW start {};
  start.cb = sizeof(start);
  start.dwFlags = STARTF_USESTDHANDLES;
  start.hStdInput = GetStdHandle(STD_INPUT_HANDLE);
  start.hStdOutput = GetStdHandle(STD_OUTPUT_HANDLE);
  start.hStdError = GetStdHandle(STD_ERROR_HANDLE);
  for (const HANDLE handle: {start.hStdInput, start.hStdOutput, start.hStdError})
  {
    SetHandleInformation(handle, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT);
  }
  PROCESS_INFORMATION process {};
  if (!CreateProcessW(nullptr, line + std::wcsspn(line, L" "), nullptr, nullptr, TRUE, CREATE_SUSPENDED | CREATE_NO_WINDOW, nullptr, nullptr, &start, &process))
  {
    return 1;
  }
  if (!AssignProcessToJobObject(job, process.hProcess))
  {
    TerminateProcess(process.hProcess, 1);
    return 1;
  }
  ResumeThread(process.hThread);
  const HANDLE either[] {process.hProcess, parent};
  WaitForMultipleObjects(2, either, FALSE, INFINITE);
  DWORD code = 1;
  GetExitCodeProcess(process.hProcess, &code);
  return static_cast<int>(code);
}

int WINAPI wWinMain(HINSTANCE, HINSTANCE, PWSTR options, int)
{
  if (std::wcsncmp(options, L"--keep ", 7) == 0)
  {
    return keep(options + 7);
  }
  std::wstring folder(32768, L'\0');
  folder.resize(GetModuleFileNameW(nullptr, folder.data(), static_cast<DWORD>(folder.size())));
  folder.resize(folder.find_last_of(L'\\') + 1);
  const std::wstring program = folder + L"app\\TALOS.exe";
  if (GetFileAttributesW(program.c_str()) == INVALID_FILE_ATTRIBUTES)
  {
    MessageBoxW(nullptr, L"Please extract the whole zip first, then start TALOS from the extracted folder.", L"TALOS", MB_ICONINFORMATION);
    return 1;
  }
  std::wstring line = L"\"" + program + L"\" " + options;

  STARTUPINFOW start {};
  start.cb = sizeof(start);
  PROCESS_INFORMATION process {};
  if (!CreateProcessW(program.c_str(), line.data(), nullptr, nullptr, FALSE, 0, nullptr, folder.c_str(), &start, &process))
  {
    MessageBoxW(nullptr, L"TALOS could not be started. A virus scanner may have removed a part of it: extract the zip again.", L"TALOS", MB_ICONERROR);
    return 1;
  }
  CloseHandle(process.hThread);
  CloseHandle(process.hProcess);
  return 0;
}

#else

#include <sched.h>
#include <signal.h>
#include <sys/prctl.h>
#include <sys/wait.h>
#include <unistd.h>

#include <climits>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

// Electron locks its pages into a sandbox. That takes user namespaces, which Ubuntu 24.04 and others only give to programs that were
// installed by the system, and the root user never gets.
static bool canSandbox()
{
  if (geteuid() == 0)
  {
    return false;
  }
  const pid_t child = fork();
  if (child == 0)
  {
    _exit(unshare(CLONE_NEWUSER) == 0 && unshare(CLONE_NEWNET) == 0 ? 0 : 1);
  }
  int status = 1;
  return child > 0 && waitpid(child, &status, 0) == child && WIFEXITED(status) && WEXITSTATUS(status) == 0;
}

static int keep(pid_t parent, char** program)
{
  prctl(PR_SET_PDEATHSIG, SIGTERM); // stays when the program takes our place
  if (getppid() != parent)
  {
    return 1; // it ended before that
  }
  execv(program[0], program);
  std::perror(program[0]);
  return 1;
}

int main(int count, char** given)
{
  if (count > 3 && std::strcmp(given[1], "--keep") == 0)
  {
    return keep(std::atoi(given[2]), given + 3);
  }
  char self[PATH_MAX];
  const ssize_t length = readlink("/proc/self/exe", self, sizeof(self));
  if (length <= 0 || length == static_cast<ssize_t>(sizeof(self)))
  {
    std::perror("fleet");
    return 1;
  }
  std::string folder(self, static_cast<size_t>(length));
  folder.resize(folder.rfind('/') + 1);
  const std::string program = folder + "app/talos";

  std::vector<const char*> options {program.c_str()};
  if (!canSandbox())
  {
    options.push_back("--no-sandbox");
  }
  options.insert(options.end(), given + 1, given + count);
  options.push_back(nullptr);
  execv(program.c_str(), const_cast<char* const*>(options.data()));
  std::perror(program.c_str());
  return 1;
}

#endif
