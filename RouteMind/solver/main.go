// A single JSON job on stdin. No project access, subprocesses or network.
package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"time"

	"github.com/zhoushoujianwork/easyeda-agent/pkg/pcbmodel"
	"github.com/zhoushoujianwork/easyeda-agent/pkg/pcbsolve"
)

type input struct {
	Board     pcbmodel.Board   `json:"board"`
	Request   pcbsolve.Request `json:"request"`
	Candidate json.RawMessage  `json:"candidate,omitempty"`
}

func decode(data []byte, v any) error {
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		return err
	}
	if dec.Decode(new(any)) != io.EOF {
		return fmt.Errorf("expected only one JSON value")
	}
	return nil
}
func run() (any, error) {
	const limit = 16 << 20
	data, err := io.ReadAll(io.LimitReader(os.Stdin, limit+1))
	if err != nil || len(data) > limit {
		return nil, fmt.Errorf("input error or job exceeds 16 MiB")
	}
	var job input
	if err = decode(data, &job); err != nil {
		return nil, err
	}
	// Empty optional geometry arrays round-trip as absent. Canonicalize
	// before projecting so replay compares the same serialized board.
	wire, err := json.Marshal(job.Board)
	if err != nil {
		return nil, err
	}
	job.Board = pcbmodel.Board{}
	if err = decode(wire, &job.Board); err != nil {
		return nil, err
	}
	// JHH_ENABLE
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	if job.Candidate != nil {
		var c pcbsolve.Candidate
		if err = decode(job.Candidate, &c); err != nil {
			return nil, err
		}
		if err = pcbsolve.Check(ctx, job.Board, job.Request, c); err != nil {
			return nil, err
		}
		return map[string]any{"status": "pass", "checked": 1}, nil
	}
	rep, err := pcbsolve.Solve(ctx, job.Board, job.Request)
	if err != nil {
		return nil, err
	}
	for _, c := range rep.Candidates {
		if err = pcbsolve.Check(ctx, job.Board, job.Request, c); err != nil {
			return nil, err
		}
	}
	if rep.Status == pcbsolve.Pass && len(rep.Candidates) == 0 {
		return nil, fmt.Errorf("missing solution")
	}
	result := map[string]any{"status": rep.Status, "reason": rep.Reason, "states": rep.States, "budget": rep.Budget,
		"exhausted": rep.Exhausted, "searchComplete": rep.SearchComplete, "candidates": rep.Candidates,
		"checked": len(rep.Candidates), "attemptCount": len(rep.Attempts)}
	if len(rep.Attempts) > 0 {
		a := rep.Attempts[0]
		a.PartialRoutes = nil
		if len(a.Conflicts) > 12 {
			a.Conflicts = a.Conflicts[:12]
		}
		result["firstAttempt"] = a
	}
	return result, nil
}
func main() {
	result, err := run()
	if err != nil {
		result = map[string]any{"status": "fail", "reason": err.Error(), "checked": 0}
	}
	if json.NewEncoder(os.Stdout).Encode(result) != nil {
		os.Exit(2)
	}
	if err != nil {
		os.Exit(1)
	}
}
