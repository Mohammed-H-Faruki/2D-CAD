// Copyright (C) 2026 the 2DCAD authors. GPL v3 or later; see LICENSE.
//go:build !windows

package main

import "os/exec"

func hideWindow(cmd *exec.Cmd) {}
