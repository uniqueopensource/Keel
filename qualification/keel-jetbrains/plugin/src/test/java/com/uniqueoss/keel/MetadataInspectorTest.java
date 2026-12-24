package com.uniqueoss.keel;

import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;

public final class MetadataInspectorTest {
    private static int pass;
    static void check(boolean condition, String name) {
        if (!condition) throw new AssertionError(name);
        System.out.println("PASS: " + name);
        pass++;
    }
    static Path safeFixture(Path root, Path example) throws Exception {
        Path project = Files.createTempDirectory(root, "fixture-");
        Path keel = Files.createDirectory(project.resolve(".keel"));
        for (String f : List.of("config.yaml","architecture.yaml","run.yaml","state.yaml","progress.yaml"))
            Files.copy(example.resolve(".keel").resolve(f), keel.resolve(f));
        return project;
    }
    static void write(Path root, String file, String payload) throws Exception {
        Files.writeString(root.resolve(".keel").resolve(file), payload, StandardCharsets.UTF_8);
    }
    static String result(Path path) { return MetadataInspector.inspect(path, () -> {}); }
    public static void main(String[] args) throws Exception {
        Path work = Path.of(args[0]).toAbsolutePath();
        Path example = Path.of(args[1]).toAbsolutePath();
        Files.createDirectories(work);
        Path fixture = safeFixture(work, example);
        byte[] old = Files.readAllBytes(fixture.resolve(".keel/architecture.yaml"));
        String summary = result(fixture);
        check(summary.contains("Configuration: canonical JSON format 1") &&
              summary.contains("Architecture: 1 modules, 0 dependencies, known languages: Python") &&
              summary.contains("0 recorded review-only command plans") &&
              summary.contains("0 built, 0 pending, 0 blocked") &&
              summary.contains("0 todo, 0 doing, 0 done, 0 blocked"), "exact Keel release fixture");
        check(Arrays.equals(old, Files.readAllBytes(fixture.resolve(".keel/architecture.yaml"))), "read-only fixture");
        write(fixture, "run.yaml", "{\"schema_version\":1,\"commands\":{\"install\":{\"argv\":[\"SECRET-DO-NOT-SHOW\"]},\"run\":null,\"test\":null,\"build\":null,\"deploy\":null}}");
        write(fixture, "state.yaml", "{\"schema_version\":1,\"status\":\"do-not-show\",\"built\":[\"SECRET-DO-NOT-SHOW\"],\"pending\":[],\"blocked\":[]}");
        write(fixture, "progress.yaml", "{\"schema_version\":1,\"tasks\":[{\"status\":\"todo\",\"title\":\"SECRET-DO-NOT-SHOW\"},{\"status\":\"done\"}]}");
        summary = result(fixture);
        check(!summary.contains("SECRET-DO-NOT-SHOW") && summary.contains("1 recorded review-only") && summary.contains("1 built") && summary.contains("1 todo, 0 doing, 1 done"), "only fixed counts, no free text");
        write(fixture,"progress.yaml","{\"schema_version\":1,\"tasks\":[{}]}");
        check(result(fixture).contains("progress.yaml: unsupported"), "missing status rejected safely");
        write(fixture,"progress.yaml","{\"schema_version\":1,\"tasks\":[],\"tasks\":[]}");
        check(result(fixture).contains("progress.yaml: unsupported"), "duplicate JSON key rejected");
        write(fixture,"progress.yaml","schema_version: 1\ntasks: []\n");
        check(result(fixture).contains("progress.yaml: unsupported"), "noncanonical YAML rejected");
        write(fixture,"progress.yaml","{\"schema_version\":2,\"tasks\":[]}");
        check(result(fixture).contains("progress.yaml: unsupported"), "unknown schema rejected");
        write(fixture,"progress.yaml","{\"schema_version\":1,\"tasks\":[\""+ "a".repeat(1024*1024) +"\"]}");
        check(result(fixture).contains("progress.yaml: unsupported"), "oversized file rejected");
        write(fixture,"progress.yaml","{\"schema_version\":1,\"tasks\":"+"[".repeat(65)+"]".repeat(65)+"}");
        check(result(fixture).contains("progress.yaml: unsupported"), "deep JSON rejected");
        Files.write(fixture.resolve(".keel/progress.yaml"),new byte[]{(byte)0xc3,0x28});
        check(result(fixture).contains("progress.yaml: unsupported"), "invalid UTF-8 rejected");
        Files.delete(fixture.resolve(".keel/progress.yaml"));
        check(result(fixture).contains("progress.yaml: absent"), "optional file absent");
        Path outside = Files.createTempFile(work, "outside-", ".yaml");
        Files.writeString(outside,"{\"schema_version\":1,\"tasks\":[]}"); 
        Files.createSymbolicLink(fixture.resolve(".keel/progress.yaml"),outside);
        check(result(fixture).contains("progress.yaml: unsupported"), "file symlink blocked");
        Files.delete(fixture.resolve(".keel/progress.yaml"));
        Files.createLink(fixture.resolve(".keel/progress.yaml"),outside);
        check(result(fixture).contains("progress.yaml: unsupported"), "file hardlink blocked");
        Files.delete(fixture.resolve(".keel/progress.yaml"));
        Path linked = Files.createTempDirectory(work,"linked-project-");
        Files.createSymbolicLink(linked.resolve(".keel"),fixture.resolve(".keel"));
        check(result(linked).contains("Configuration unavailable"), "directory symlink blocked");
        Path noKeel = Files.createTempDirectory(work, "absent-project-");
        check(result(noKeel).contains("configuration is absent"), "missing Keel configuration");
        AtomicInteger calls = new AtomicInteger();
        MetadataInspector.inspect(fixture, calls::incrementAndGet);
        check(calls.get() == 5, "cancellation checkpoint before fixed records");
        System.out.println("TOTAL " + pass + "/16 passed");
    }
}
