package common

// Version is set by release builds using -ldflags -X.
var Version = "dev"

// UpstreamVersion records which upstream release this fork is based on.
// Bump it whenever upstream releases are merged into the development branch.
var UpstreamVersion = "v2.1.8"
