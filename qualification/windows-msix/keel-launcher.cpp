// Native Windows console launcher. No shell, command interpretation, installs or network.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <cstdio>
#include <string>
#include <vector>
#include "quote.hpp"
int wmain(int argc,wchar_t** argv) {
    wchar_t path[32768];
    DWORD n=GetModuleFileNameW(nullptr,path,32768);
    if(!n || n>=32768) { std::fputs("Keel: cannot resolve module path\n",stderr);return 126; }
    std::wstring base(path,n);
    auto slash=base.find_last_of(L"\\/");
    if(slash==std::wstring::npos) return 126;
    base.resize(slash);
    const std::wstring node=base+L"\\node.exe", entry=base+L"\\Keel\\bin\\keel.mjs";
    std::wstring cmd=win_quote(node)+L" "+win_quote(entry);
    for(int i=1;i<argc;i++) { cmd+=L" ";cmd+=win_quote(argv[i]);if(cmd.size()>=32767) return 126; }
    std::vector<wchar_t> mutable_cmd(cmd.begin(),cmd.end());mutable_cmd.push_back(L'\0');
    SetEnvironmentVariableW(L"NODE_OPTIONS",nullptr);
    SetEnvironmentVariableW(L"NODE_PATH",nullptr);
    STARTUPINFOW si{};si.cb=sizeof(si);
    PROCESS_INFORMATION pi{};
    if(!CreateProcessW(node.c_str(),mutable_cmd.data(),nullptr,nullptr,TRUE,0,nullptr,nullptr,&si,&pi)) {
        std::fprintf(stderr,"Keel: cannot start packaged Node (Windows error %lu)\n",(unsigned long)GetLastError());return 126;
    }
    CloseHandle(pi.hThread);
    if(WaitForSingleObject(pi.hProcess,INFINITE)!=WAIT_OBJECT_0){CloseHandle(pi.hProcess);return 126;}
    DWORD status=126;GetExitCodeProcess(pi.hProcess,&status);CloseHandle(pi.hProcess);
    return static_cast<int>(status);
}
