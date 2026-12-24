package com.uniqueoss.keel;

import java.math.BigDecimal;
import java.util.*;
import static com.uniqueoss.keel.MetadataInspector.Invalid;

final class StrictJson {
    private final String input;
    private int pos, nodes;
    StrictJson(String input) { this.input = input; }
    Object parse() throws Invalid {
        Object value = value(0);
        white();
        if (pos != input.length()) throw new Invalid();
        return value;
    }
    private void white() {
        while (pos < input.length() && " \t\r\n".indexOf(input.charAt(pos)) >= 0) pos++;
    }
    private Object value(int depth) throws Invalid {
        white();
        if (depth > 64 || ++nodes > 100000 || pos >= input.length()) throw new Invalid();
        char c = input.charAt(pos);
        if (c == '{') return object(depth);
        if (c == '[') return array(depth);
        if (c == '"') return string();
        if (input.startsWith("true", pos)) { pos += 4; return true; }
        if (input.startsWith("false", pos)) { pos += 5; return false; }
        if (input.startsWith("null", pos)) { pos += 4; return null; }
        return number();
    }
    private Map<String,Object> object(int depth) throws Invalid {
        pos++; white();
        Map<String,Object> result = new LinkedHashMap<>();
        if (take('}')) return result;
        while (true) {
            white();
            if (pos >= input.length() || input.charAt(pos) != '"') throw new Invalid();
            String key = string();
            if (result.containsKey(key)) throw new Invalid();
            white();
            if (!take(':')) throw new Invalid();
            result.put(key, value(depth + 1));
            white();
            if (take('}')) return result;
            if (!take(',')) throw new Invalid();
        }
    }
    private List<Object> array(int depth) throws Invalid {
        pos++; white();
        List<Object> result = new ArrayList<>();
        if (take(']')) return result;
        while (true) {
            result.add(value(depth + 1)); white();
            if (take(']')) return result;
            if (!take(',')) throw new Invalid();
        }
    }
    private boolean take(char c) {
        if (pos < input.length() && input.charAt(pos) == c) { pos++; return true; }
        return false;
    }
    private String string() throws Invalid {
        pos++;
        StringBuilder sb = new StringBuilder();
        while (pos < input.length()) {
            char c = input.charAt(pos++);
            if (c == '"') return sb.toString();
            if (c < 0x20) throw new Invalid();
            if (c != '\\') { sb.append(c); continue; }
            if (pos >= input.length()) throw new Invalid();
            char e = input.charAt(pos++);
            switch(e) {
                case '"','\\','/' -> sb.append(e);
                case 'b' -> sb.append('\b');
                case 'f' -> sb.append('\f');
                case 'n' -> sb.append('\n');
                case 'r' -> sb.append('\r');
                case 't' -> sb.append('\t');
                case 'u' -> {
                    if (pos + 4 > input.length()) throw new Invalid();
                    int code = 0;
                    for (int i=0;i<4;i++) {
                        char x = input.charAt(pos++);
                        int digit = (x >= '0' && x <= '9') ? x - '0' : (x >= 'a' && x <= 'f') ? x-'a'+10 : (x >= 'A' && x <= 'F') ? x-'A'+10 : -1;
                        if (digit < 0) throw new Invalid();
                        code = code*16+digit;
                    }
                    sb.append((char)code);
                }
                default -> throw new Invalid();
            }
        }
        throw new Invalid();
    }
    private Object number() throws Invalid {
        int start = pos;
        take('-');
        if (!take('0')) {
            if (pos >= input.length() || input.charAt(pos) < '1' || input.charAt(pos) > '9') throw new Invalid();
            digits();
        }
        if (take('.')) { int before = pos; digits(); if (before == pos) throw new Invalid(); }
        if (take('e') || take('E')) {
            if (!take('+')) take('-');
            int before = pos; digits(); if (before == pos) throw new Invalid();
        }
        if (pos - start > 128) throw new Invalid();
        try { return new BigDecimal(input.substring(start, pos)); }
        catch (NumberFormatException e) { throw new Invalid(); }
    }
    private void digits() {
        while (pos < input.length() && input.charAt(pos)>='0' && input.charAt(pos)<='9') pos++;
    }
}
