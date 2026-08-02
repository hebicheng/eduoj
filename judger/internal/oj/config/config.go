package config

import (
	"flag"
	"os"
	"runtime"
)

// Config holds all configuration for the oj-judger service.
type Config struct {
	HTTPAddr         string
	JudgeTestcaseDir string
	JudgeTmpDir      string
	Parallelism      int
	AuthToken        string
	GoJudgeAddr      string // empty = embedded mode
	MountConf        string
	TmpFsParam       string
	SeccompConf      string
	CgroupPrefix     string
	EnableClone3     bool
	Release          bool
}

// Load reads configuration from command-line flags and environment variables.
func Load() *Config {
	c := &Config{}

	flag.StringVar(&c.HTTPAddr, "http-addr", envOrDefault("JUDGER_HTTP_ADDR", ":5090"), "HTTP listen address")
	flag.StringVar(&c.JudgeTestcaseDir, "judge-testcase-dir", envOrDefault("JUDGER_TESTCASE_DIR", "/judge-testcase"), "testcase storage directory")
	flag.StringVar(&c.JudgeTmpDir, "judge-tmp-dir", envOrDefault("JUDGER_TMP_DIR", "/judge-tmp"), "judge temporary directory")
	flag.IntVar(&c.Parallelism, "parallelism", envOrDefaultInt("JUDGER_PARALLELISM", runtime.NumCPU()), "max concurrent judge requests")
	flag.StringVar(&c.AuthToken, "auth-token", os.Getenv("JUDGER_AUTH_TOKEN"), "API bearer token")
	flag.StringVar(&c.GoJudgeAddr, "go-judge-addr", os.Getenv("JUDGER_GO_JUDGE_ADDR"), "external go-judge address (empty = embedded)")
	flag.StringVar(&c.MountConf, "mount-conf", envOrDefault("JUDGER_MOUNT_CONF", "mount.yaml"), "sandbox mount config")
	flag.StringVar(&c.TmpFsParam, "tmp-fs-param", envOrDefault("JUDGER_TMP_FS_PARAM", "size=128m,nr_inodes=4k"), "sandbox tmpfs params")
	flag.StringVar(&c.SeccompConf, "seccomp-conf", envOrDefault("JUDGER_SECCOMP_CONF", "seccomp.yaml"), "seccomp filter config")
	flag.StringVar(&c.CgroupPrefix, "cgroup-prefix", envOrDefault("JUDGER_CGROUP_PREFIX", "gojudge"), "sandbox cgroup prefix")
	flag.BoolVar(&c.EnableClone3, "enable-clone3", os.Getenv("JUDGER_ENABLE_CLONE3") == "true", "enable clone3 cgroup-fd fast path")
	flag.BoolVar(&c.Release, "release", os.Getenv("JUDGER_RELEASE") == "true", "production log mode")

	flag.Parse()

	// Ensure directories exist
	os.MkdirAll(c.JudgeTestcaseDir, 0755)
	os.MkdirAll(c.JudgeTmpDir, 0755)
	if c.Parallelism <= 0 {
		c.Parallelism = runtime.NumCPU()
	}

	return c
}

func envOrDefault(key, defaultVal string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return defaultVal
}

func envOrDefaultInt(key string, defaultVal int) int {
	if v := os.Getenv(key); v != "" {
		// simple atoi
		var n int
		for _, c := range v {
			if c < '0' || c > '9' {
				return defaultVal
			}
			n = n*10 + int(c-'0')
		}
		return n
	}
	return defaultVal
}
