package com.uniqueoss.keel;

import java.io.IOException;
import java.math.BigDecimal;
import java.nio.ByteBuffer;
import java.nio.channels.SeekableByteChannel;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.*;

final class MetadataInspector {
    private static final int LIMIT = 1024 * 1024;
    private static final Set<String> LANGUAGES = Set.of("Python","JavaScript","TypeScript","Java","Go","Rust","C","C++","C#","Kotlin","Ruby","PHP","Swift","Dart","HTML","CSS","Shell","SQL","R","Scala");
    private static final List<String> COMMANDS = List.of("install", "run", "test", "build", "deploy");
    private static final List<String> TASKS = List.of("todo", "doing", "done", "blocked");
    private static final LinkOption NOFOLLOW = LinkOption.NOFOLLOW_LINKS;

    static String inspect(Path root, Runnable cancel) {
        String prefix = "Keel local metadata (format 1)\nRead-only counts; not a drift or security verification.\n";
        try {
            if (root == null || root.getFileSystem() != FileSystems.getDefault()) return prefix + "\nLocal project required.";
            Path normalized = root.toAbsolutePath().normalize();
            if (normalized.toString().startsWith("\\\\")) return prefix + "\nNetwork roots are not supported.";
            requireDirectoryChain(normalized);
            Path dir = normalized.resolve(".keel");
            requireDirectoryChain(dir);
            cancel.run();
            Map<?,?> config = record(dir, "config.yaml");
            if (!"json-compatible-yaml".equals(config.get("format"))) throw new Invalid();
            list(config.get("adapters"));
            StringBuilder result = new StringBuilder(prefix).append("\nConfiguration: canonical JSON format 1\n");
            for (String file : List.of("architecture.yaml", "run.yaml", "state.yaml", "progress.yaml")) {
                cancel.run();
                try {
                    Map<?,?> doc = record(dir, file);
                    String report = switch (file) {
                        case "architecture.yaml" -> architecture(doc);
                        case "run.yaml" -> run(doc);
                        case "state.yaml" -> state(doc);
                        case "progress.yaml" -> progress(doc);
                        default -> throw new Invalid();
                    };
                    result.append(report).append('\n');
                } catch (NoSuchFileException e) {
                    result.append(file).append(": absent\n");
                } catch (UnsupportedOperationException e) {
                    result.append(file).append(": link verification unavailable\n");
                } catch (IOException | Invalid | SecurityException e) {
                    result.append(file).append(": unsupported, unavailable or blocked\n");
                }
            }
            return result.toString();
        } catch (NoSuchFileException e) {
            return prefix + "\nKeel configuration is absent. Initialize it explicitly with the Keel CLI.";
        } catch (UnsupportedOperationException e) {
            return prefix + "\nHardlink verification is unavailable on this filesystem. No metadata was read.";
        } catch (IOException | Invalid | SecurityException e) {
            return prefix + "\nConfiguration unavailable, unsupported or blocked. Check trusted local Keel metadata.";
        }
    }

    private static void requireDirectoryChain(Path path) throws IOException, Invalid {
        Path current = path.getRoot();
        if (current == null) throw new Invalid();
        for (Path part : path) {
            current = current.resolve(part);
            BasicFileAttributes attr = Files.readAttributes(current, BasicFileAttributes.class, NOFOLLOW);
            if (!attr.isDirectory() || attr.isSymbolicLink() || attr.isOther()) throw new Invalid();
            if (!current.toRealPath().equals(current)) throw new Invalid();
        }
    }

    private static Map<?,?> record(Path dir, String name) throws IOException, Invalid {
        requireDirectoryChain(dir);
        Path file = dir.resolve(name);
        BasicFileAttributes a = Files.readAttributes(file, BasicFileAttributes.class, NOFOLLOW);
        if (!a.isRegularFile() || a.isSymbolicLink() || a.isOther() || a.size() > LIMIT || !file.toRealPath().equals(file)) throw new Invalid();
        // Only read when the local provider exposes reliable link count. No fallback to an
        // unsafe read. Windows/non-Unix providers are explicitly unsupported for this operation.
        requireSingleLink(file);
        ByteBuffer buffer = ByteBuffer.allocate(LIMIT + 1);
        try (SeekableByteChannel channel = Files.newByteChannel(file, Set.of(StandardOpenOption.READ, NOFOLLOW))) {
            while (buffer.hasRemaining() && channel.read(buffer) != -1) { }
        }
        requireDirectoryChain(dir);
        BasicFileAttributes b = Files.readAttributes(file, BasicFileAttributes.class, NOFOLLOW);
        requireSingleLink(file);
        if (buffer.position() > LIMIT || !b.isRegularFile() || b.isSymbolicLink() || b.isOther()
            || !Objects.equals(a.fileKey(), b.fileKey()) || a.fileKey() == null
            || a.size() != b.size() || buffer.position() != b.size()
            || !a.lastModifiedTime().equals(b.lastModifiedTime()) || !file.toRealPath().equals(file)) throw new Invalid();
        buffer.flip();
        String json;
        try {
            json = StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT).decode(buffer).toString();
        } catch (CharacterCodingException e) { throw new Invalid(); }
        Map<?,?> result = map(new StrictJson(json).parse());
        Object version = result.get("schema_version");
        if (!(version instanceof BigDecimal number) || number.compareTo(BigDecimal.ONE) != 0) throw new Invalid();
        return result;
    }

    private static void requireSingleLink(Path path) throws IOException, Invalid {
        Object count;
        try {
            count = Files.getAttribute(path, "unix:nlink", NOFOLLOW);
        } catch (IllegalArgumentException e) {
            throw new UnsupportedOperationException();
        }
        if (!(count instanceof Number n) || n.longValue() != 1) throw new Invalid();
    }
    private static Map<?,?> map(Object o) throws Invalid { if (o instanceof Map<?,?> m) return m; throw new Invalid(); }
    private static List<?> list(Object o) throws Invalid { if (o instanceof List<?> l) return l; throw new Invalid(); }
    private static String architecture(Map<?,?> d) throws Invalid {
        List<?> langs = list(map(d.get("project")).get("languages"));
        TreeSet<String> known = new TreeSet<>();
        for (Object value : langs) if (value instanceof String s && LANGUAGES.contains(s)) known.add(s);
        int modules = list(d.get("modules")).size();
        int deps = list(d.get("dependencies")).size();
        boolean reportedComplete = Boolean.TRUE.equals(map(d.get("observation")).get("complete"));
        return "Architecture: " + modules + " modules, " + deps + " dependencies, known languages: " +
            (known.isEmpty() ? "none listed" : String.join(", ", known)) +
            "; recorded observation complete: " + (reportedComplete ? "yes" : "not stated");
    }
    private static String run(Map<?,?> d) throws Invalid {
        Map<?,?> commands = map(d.get("commands"));
        int count = 0;
        for (String key : COMMANDS) {
            if (!commands.containsKey(key)) throw new Invalid();
            if (commands.get(key) != null) { map(commands.get(key)); count++; }
        }
        return "Run: " + count + " recorded review-only command plans (not executed)";
    }
    private static String state(Map<?,?> d) throws Invalid {
        return "State (user reported, not verified): " + list(d.get("built")).size() + " built, " +
            list(d.get("pending")).size() + " pending, " + list(d.get("blocked")).size() + " blocked";
    }
    private static String progress(Map<?,?> d) throws Invalid {
        int[] totals = new int[TASKS.size()];
        for (Object task : list(d.get("tasks"))) {
            Object status = map(task).get("status");
            int index = status instanceof String label ? TASKS.indexOf(label) : -1;
            if (index < 0) throw new Invalid();
            totals[index]++;
        }
        return "Progress (user reported, not verified): " + totals[0] + " todo, " + totals[1] + " doing, " +
            totals[2] + " done, " + totals[3] + " blocked";
    }
    static final class Invalid extends Exception { private static final long serialVersionUID = 1L; }
}
