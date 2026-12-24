#include "quote.hpp"
#include <cassert>
#include <iostream>
int main(){
assert(win_quote(L"")==L"\"\"");
assert(win_quote(L"plain")==L"\"plain\"");
assert(win_quote(L"C:\\a b")==L"\"C:\\a b\"");
assert(win_quote(L"word\"code")==L"\"word\\\"code\"");
assert(win_quote(L"C:\\dir\\")==L"\"C:\\dir\\\\\"");
assert(win_quote(L"α β")==L"\"α β\"");
std::cout<<"6 Windows argument quoting unit cases passed (host C++ logic only).\n";
}
