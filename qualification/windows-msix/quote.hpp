#pragma once
#include <string>
// Always quote, implementing MS CRT's command-line argument parsing rules.
// Backslashes before a quote or final delimiter are doubled.
inline std::wstring win_quote(const std::wstring& arg) {
    std::wstring out=L"\"";
    size_t back=0;
    for(wchar_t c:arg) {
        if(c==L'\\') { ++back; continue; }
        if(c==L'"') { out.append(back*2+1,L'\\');out+=L'"'; }
        else { out.append(back,L'\\');out+=c; }
        back=0;
    }
    out.append(back*2,L'\\');out+=L'"';
    return out;
}
