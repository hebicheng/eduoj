package env

import "time"

// Config defines parameters to create environment builder
type Config struct {
	ContainerInitPath  string
	TmpFsParam         string
	NetShare           bool
	MountConf          string
	SeccompConf        string
	CgroupPrefix       string
	ContainerCredStart int
	EnableCPURate      bool
	EnableClone3       bool
	CPUCfsPeriod       time.Duration
	NoFallback         bool
}
