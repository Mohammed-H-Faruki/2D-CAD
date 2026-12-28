// Copyright (C) 2026 the 2DCAD authors. GPL v3 or later; see LICENSE.
//go:build windows

package main

import (
	"os/exec"
	"syscall"
)

// hideWindow keeps the console converter from flashing a window.
func hideWindow(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000} // CREATE_NO_WINDOW
}
