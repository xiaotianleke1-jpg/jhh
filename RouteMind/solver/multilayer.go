// jhh extension for easyeda-agent/pkg/pcbsolve. See UPSTREAM-LICENSE.
package pcbsolve

import (
	"context"
	"fmt"
	"math"
	"strings"

	"github.com/zhoushoujianwork/easyeda-agent/pkg/pcbmodel"
	"github.com/zhoushoujianwork/easyeda-agent/pkg/pcbrouting"
)

// This bridge models through holes only. Copper is ordered physically,
// not sorted by numeric layer ID. An absent reference is never inferred.
func validateStack(b pcbmodel.Board, r Request) error {
	ls := b.Stackup.Copper
	switch len(ls) {
	case 4, 6, 8, 10:
	default:
		return fmt.Errorf("jhh requires 4, 6, 8 or 10 copper layers")
	}
	if err := b.Validate(false); err != nil {
		return err
	}
	index := map[int]int{}
	planes := map[int]string{}
	for i, l := range ls {
		want := 14 + i
		if i == 0 {
			want = 1
		}
		if i == len(ls)-1 {
			want = 2
		}
		if l.ID != want || ((want == 1 || want == 2) && l.Role != "signal") {
			return fmt.Errorf("invalid physical order or outer layer role at index %d", i)
		}
		index[l.ID] = i
		if l.Role == "plane" {
			planes[l.ID] = l.PlaneNet
		} else if l.PlaneNet != "" {
			return fmt.Errorf("signal layer cannot declare a plane net")
		}
	}
	measured := map[int]bool{}
	for _, g := range b.Regions {
		if len(g.Points) > 0 && len(g.Contours) > 0 {
			return fmt.Errorf("ambiguous contours for %s", g.ID)
		}
		if g.Kind == "rule" {
			if len(g.Rules) == 0 {
				return fmt.Errorf("empty rule for %s", g.ID)
			}
			for _, rule := range g.Rules {
				if rule != "no-wires" && rule != "no-vias" {
					return fmt.Errorf("unsupported region rule %s", rule)
				}
			}
		} else {
			if strings.TrimSpace(g.Net) == "" {
				return fmt.Errorf("copper net missing for %s", g.ID)
			}
			if n, ok := planes[g.Layer]; ok {
				if g.Net != n {
					return fmt.Errorf("conflicting plane copper on layer %d", g.Layer)
				}
				measured[g.Layer] = true
			}
		}
	}
	if len(planes) != len(measured) {
		return fmt.Errorf("plane requires explicit measured copper geometry")
	}
	for _, v := range b.Vias {
		if !(v.From == 1 && v.To == 2 || v.From == 2 && v.To == 1) {
			return fmt.Errorf("unsupported via span %s", v.ID)
		}
	}
	for _, d := range r.Routing.Demands {
		if d.Gap != nil {
			if _, err := gapEnds(b, d); err != nil {
				return err
			}
		}
		if d.From == d.To {
			return fmt.Errorf("identical terminals for %s", d.ID)
		}
		if len(planes) > 0 || d.ReferenceLayer != 0 {
			if _, ok := planes[d.ReferenceLayer]; !ok {
				return fmt.Errorf("demand %s requires a measured plane reference", d.ID)
			}
			for _, l := range d.Layers {
				if math.Abs(float64(index[l]-index[d.ReferenceLayer])) != 1 {
					return fmt.Errorf("demand %s is not adjacent to reference plane", d.ID)
				}
			}
		}
		for _, ref := range []string{d.From, d.To} {
			p, _, ok := b.Pad(ref)
			found := false
			for _, l := range d.Layers {
				if padOnLayer(p, l) {
					found = true
				}
			}
			if !ok || !found {
				return fmt.Errorf("missing or unreachable terminal %s", ref)
			}
		}
	}
	return nil
}

// Require the full track projection to fit in a single supplied copper
// island, including its holes. This is a geometric test, not an SI model.
func overReference(b pcbmodel.Board, d Demand, a, z pcbmodel.Point) bool {
	if d.ReferenceLayer == 0 {
		return true
	}
	for _, g := range b.Regions {
		if g.Kind != "copper" || g.Layer != d.ReferenceLayer {
			continue
		}
		rings := g.Contours
		if len(rings) == 0 {
			rings = [][]pcbmodel.Point{g.Points}
		}
		if !pointInCompound(a, rings) || !pointInCompound(z, rings) {
			continue
		}
		inside := true
		for _, ring := range rings {
			for i, p := range ring {
				if segmentDistance(a, z, p, ring[(i+1)%len(ring)]) < d.Width/2-1e-7 {
					inside = false
					break
				}
			}
		}
		if inside {
			return true
		}
	}
	return false
}

func layerJob(b pcbmodel.Board, r RoutingRequest, d Demand) pcbrouting.LayerRequest {
	from, _, _ := b.Pad(d.From)
	to, _, _ := b.Pad(d.To)
	ends := func(p pcbmodel.Pad) []int {
		var ids []int
		for _, l := range d.Layers {
			if padOnLayer(p, l) {
				ids = append(ids, l)
			}
		}
		return ids
	}
	return pcbrouting.LayerRequest{From: from.Center, To: to.Center, Layers: d.Layers,
		FromLayers: ends(from), ToLayers: ends(to), Step: r.Step, MaxDetour: r.MaxDetour,
		MaxStates: r.MaxStates, MaxVias: d.MaxVias, ViaCost: 2 * b.Rules.ViaDiameter,
		ViaSpacing: b.Rules.ViaDiameter + b.Rules.Clearance}
}

func layerChecks(b pcbmodel.Board, d Demand, selected []pcbrouting.JointCandidate, observe func(Conflict)) (pcbrouting.LayerSegmentClear, pcbrouting.ViaSiteClear) {
	checks := map[int]pcbrouting.SegmentClear{}
	for _, l := range d.Layers {
		checks[l] = segmentClearObserved(b, d, l, selected, observe)
	}
	clear := func(layer int, a, z pcbrouting.Point) bool {
		f := checks[layer]
		return f != nil && f(a, z) && overReference(b, d, a, z)
	}
	via := func(at pcbrouting.Point) bool {
		margin := b.Rules.ViaDiameter/2 + b.Rules.Clearance
		if !viaClear(b, d, at, selected, nil) {
			return false
		}
		// Also reject same-net via-in-pad and overlapping holes. Changing
		// only two signal layers still consumes copper on the entire stack.
		for _, c := range b.Components {
			for _, p := range c.Pads {
				if padPointDistance(p, at) < margin-1e-7 {
					return false
				}
			}
		}
		for _, v := range b.Vias {
			if pointDistance(v.At, at) < margin+v.Diameter/2-1e-7 {
				return false
			}
		}
		for _, c := range selected {
			for _, v := range c.Vias {
				if pointDistance(v.At, at) < margin+v.Diameter/2-1e-7 {
					return false
				}
			}
		}
		for _, g := range b.Regions {
			if g.Kind == "rule" && containsString(g.Rules, "no-vias") && polylineHitsRegion(at, at, g, margin) {
				return false
			}
		}
		return true
	}
	return clear, via
}

func multiCandidates(ctx context.Context, b pcbmodel.Board, r RoutingRequest, d Demand, selected []pcbrouting.JointCandidate, remaining int, observe func(Conflict)) ([]pcbrouting.JointCandidate, int, string, error) {
	job := layerJob(b, r, d)
	clear, via := layerChecks(b, d, selected, observe)
	if d.Gap != nil {
		return routeGap(ctx, b, d, selected, job, clear, via, remaining)
	}
	var out []pcbrouting.JointCandidate
	used := 0
	// Rerun without each layer used by the first path, when both pads
	// remain reachable. Charge these alternatives to the same joint budget.
	trials := [][]int{d.Layers}
	for i := 0; i < len(trials); i++ {
		job.Layers = trials[i]
		job.MaxStates = minInt(remaining-used, r.MaxStates)
		if job.MaxStates < 1 {
			return out, used, "state-budget", nil
		}
		if err := job.Validate(); err != nil {
			if i == 0 {
				return nil, used, "invalid-request", err
			}
			continue
		}
		result, err := pcbrouting.SolveLayers(ctx, job, clear, via)
		used += result.States
		if err != nil {
			return nil, used, result.Reason, err
		}
		if result.Reason == "state-budget" || result.Reason == "grid-limit" {
			return out, used, result.Reason, nil
		}
		if result.Status != pcbrouting.Found {
			continue
		}
		candidate := pcbrouting.JointCandidate{DemandID: d.ID}
		excluded := map[int]bool{}
		for k, leg := range result.Legs {
			candidate.Routes = append(candidate.Routes, pcbrouting.LayerRoute{
				ID: fmt.Sprintf("%s-r%d", d.ID, k), Net: d.Net, Layer: leg.Layer, Width: d.Width, Points: leg.Points})
			if i == 0 && !excluded[leg.Layer] {
				excluded[leg.Layer] = true
				var alt []int
				for _, l := range d.Layers {
					if l != leg.Layer {
						alt = append(alt, l)
					}
				}
				trials = append(trials, alt)
			}
		}
		for k, v := range result.Vias {
			candidate.Vias = append(candidate.Vias, pcbrouting.RouteVia{
				ID: fmt.Sprintf("%s-v%d", d.ID, k), Net: d.Net, At: v, Diameter: b.Rules.ViaDiameter, Drill: b.Rules.ViaDrill, From: 1, To: 2})
		}
		out = append(out, candidate)
	}
	return out, used, "", nil
}

// Rebuild the witness from external route data rather than trusting search
// state or metrics. Every adjacent pair of legs needs one exact transition.
func checkMulti(ctx context.Context, b pcbmodel.Board, r RoutingRequest, d Demand, c pcbrouting.JointCandidate, selected []pcbrouting.JointCandidate) error {
	if c.DemandID != d.ID {
		return fmt.Errorf("wrong demand")
	}
	var legs []pcbrouting.LayerLeg
	var vias []pcbrouting.Point
	for i, s := range c.Routes {
		if s.ID != fmt.Sprintf("%s-r%d", d.ID, i) || s.Net != d.Net || s.Width != d.Width || len(s.Points) < 2 {
			return fmt.Errorf("invalid route metadata or empty leg")
		}
		legs = append(legs, pcbrouting.LayerLeg{Layer: s.Layer, Points: s.Points})
	}
	for i, v := range c.Vias {
		if v.ID != fmt.Sprintf("%s-v%d", d.ID, i) || v.Net != d.Net || v.From != 1 || v.To != 2 || v.Diameter != b.Rules.ViaDiameter || v.Drill != b.Rules.ViaDrill {
			return fmt.Errorf("wrong through via identity, span or dimensions")
		}
		vias = append(vias, v.At)
	}
	clear, via := layerChecks(b, d, selected, nil)
	if d.Gap != nil {
		if len(legs) != 1 || len(vias) != 0 || legs[0].Layer != d.Layers[0] {
			return fmt.Errorf("gap changes layer")
		}
		ends, err := gapEnds(b, d)
		if err != nil {
			return err
		}
		return checkGap(ctx, b, d, selected, layerJob(b, r, d), clear, via, ends, legs[0].Points)
	}
	return pcbrouting.CheckLayers(ctx, layerJob(b, r, d), legs, vias, clear, via)
}
