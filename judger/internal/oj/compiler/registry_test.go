package compiler

import "testing"

func TestJavaCommandUsesMainAndClassArchive(t *testing.T) {
	lang, err := NewRegistry().Get("java21")
	if err != nil {
		t.Fatalf("get java21: %v", err)
	}

	if got := lang.SourceFileName("sub-1"); got != "Main.java" {
		t.Fatalf("SourceFileName() = %q, want Main.java", got)
	}
	if got := lang.ExeFileName("sub-1"); got != "classes.tar" {
		t.Fatalf("ExeFileName() = %q, want classes.tar", got)
	}

	compile := lang.BuildCompileCommand("Main.java", "classes.tar")
	if len(compile) != 3 || compile[0] != "/bin/sh" || compile[1] != "-c" {
		t.Fatalf("unexpected compile command: %#v", compile)
	}
	if compile[2] != "mkdir -p classes && javac -d classes Main.java && tar -cf classes.tar classes" {
		t.Fatalf("unexpected shell compile command: %q", compile[2])
	}

	run := lang.BuildRunCommand("Main.java", "classes.tar", 512)
	if len(run) != 3 || run[0] != "/bin/sh" || run[1] != "-c" {
		t.Fatalf("unexpected run command: %#v", run)
	}
	if run[2] != "tar -xf classes.tar && exec java -cp classes -Xmx512m Main" {
		t.Fatalf("unexpected shell run command: %q", run[2])
	}
}
