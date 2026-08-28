#include "creo_bridge/process_probe.hpp"

#include <algorithm>
#include <cctype>

#ifdef _WIN32
#define NOMINMAX
#include <windows.h>
#include <tlhelp32.h>
#endif

namespace creo_bridge {

CreoProcessProbeResult detect_creo_processes() {
  std::vector<std::string> processes;
#ifdef _WIN32
  const HANDLE snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
  if (snapshot == INVALID_HANDLE_VALUE) {
    return CreoProcessProbeResult{false, {}, {"Unable to create a Windows process snapshot."}};
  }
  PROCESSENTRY32 entry{};
  entry.dwSize = sizeof(PROCESSENTRY32);
  if (Process32First(snapshot, &entry)) {
    do {
      std::string exe(entry.szExeFile);
      std::transform(exe.begin(), exe.end(), exe.begin(), [](char ch) {
        return static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
      });
      if (exe == "parametric.exe" || exe == "xtop.exe" || exe == "pro_comm_msg.exe" || exe == "creoagent.exe") {
        std::string name(exe.begin(), exe.end());
        if (name.size() > 4 && name.substr(name.size() - 4) == ".exe") {
          name.resize(name.size() - 4);
        }
        processes.push_back(name);
      }
    } while (Process32Next(snapshot, &entry));
  }
  CloseHandle(snapshot);
#else
  return CreoProcessProbeResult{false, {}, {"Automatic Creo process probing is currently implemented for Windows hosts."}};
#endif
  std::sort(processes.begin(), processes.end());
  processes.erase(std::unique(processes.begin(), processes.end()), processes.end());
  return CreoProcessProbeResult{!processes.empty(), processes, {}};
}

}  // namespace creo_bridge
