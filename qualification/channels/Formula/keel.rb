require "shellwords"

class Keel < Formula
  desc "Local codebase specification and project memory CLI"
  homepage "https://github.com/uniqueopensource/Keel"
  url "https://github.com/uniqueopensource/Keel/releases/download/v0.1.0/Keel-portable-0.1.0.tar.gz"
  version "0.1.0"
  sha256 "33aeda9fef1a7b0eab1b44fc9a4abb8017d7a81bbb566142746922915f21ce78"
  license "Apache-2.0"

  depends_on "node@24"

  def install
    libexec.install "bin", "src", "templates", "schemas", "docs", "LICENSE", "README.md"
    node = Formula["node@24"].opt_bin/"node"
    (bin/"keel").write <<~SH
      #!/bin/sh
      if ! #{Shellwords.escape(node.to_s)} -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major === 24 && minor >= 24 ? 0 : 1)'; then
        printf '%s\n' 'Keel requires Node.js 24.24 or later in the 24.x line.' >&2
        exit 1
      fi
      exec #{Shellwords.escape(node.to_s)} #{Shellwords.escape((libexec/"bin/keel.mjs").to_s)} "$@"
    SH
    chmod 0755, bin/"keel"
  end

  test do
    File.write(testpath/"package.json", '{"name":"keel-brew-fixture","scripts":{"test":"not-executed"}}')
    system bin/"keel", "--help"
    system bin/"keel", "--root", testpath, "init"
    system bin/"keel", "--root", testpath, "verify"
    File.write(testpath/"package.json", '{"name":"keel-brew-fixture","scripts":{"test":"not-executed","build":"not-executed"}}')
    cmd = [bin/"keel", "--root", testpath, "--json", "verify"].map { |x| Shellwords.escape(x.to_s) }.join(" ")
    assert_match "observed-drift", shell_output(cmd, 1)
    system bin/"keel", "--root", testpath, "update"
    system bin/"keel", "--root", testpath, "verify"
  end
end
