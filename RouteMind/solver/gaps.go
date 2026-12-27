// Restore only the missing interval of measured tracks. The terminal disks
// are synthetic. The existing tracks, layers and entry tangents are binding.
package pcbsolve

import (
	"context"
	"fmt"
	"math"

	"github.com/zhoushoujianwork/easyeda-agent/pkg/pcbmodel"
	"github.com/zhoushoujianwork/easyeda-agent/pkg/pcbrouting"
)

type TraceGap struct {
	FromID   string           `json:"fromId"`
	ToID     string           `json:"toId"`
	ExtraMil float64          `json:"extraMil,omitempty"`
	Planned  []pcbmodel.Point `json:"planned,omitempty"`
}
type tips [4]pcbmodel.Point

func gapEnds(b pcbmodel.Board, d Demand) (tips, error) {
	var ends tips
	g := d.Gap
	if g != nil && (g.ExtraMil < 0 || g.ExtraMil > 200 || g.ExtraMil > 0 && g.ExtraMil < 1) {
		return ends, fmt.Errorf("unsupported gap extension")
	}
	if g == nil || g.FromID == "" || g.ToID == "" || g.FromID == g.ToID || len(d.Layers) != 1 || d.MaxVias != 0 {
		return ends, fmt.Errorf("gap requires two distinct track IDs on one layer without new vias")
	}
	if g.Planned != nil && (len(g.Planned) < 2 || len(g.Planned) > 160 || g.ExtraMil == 0 && len(g.Planned) != 2) {
		return ends, fmt.Errorf("invalid fixed length plan")
	}
	for i, id := range []string{g.FromID, g.ToID} {
		p, _, ok := b.Pad([]string{d.From, d.To}[i])
		if !ok || p.Net != d.Net || p.Layer != d.Layers[0] || p.Width != d.Width || p.Height != d.Width {
			return ends, fmt.Errorf("invalid terminal on %s", id)
		}
		hits := 0
		for _, t := range b.Tracks {
			if t.ID != id {
				continue
			}
			hits++
			if t.Layer != p.Layer || t.Width != d.Width || t.Net != d.Net || len(t.Points) != 2 || t.Points[0] == t.Points[1] {
				return ends, fmt.Errorf("invalid retained track %s", id)
			}
			a, z := t.Points[0], t.Points[1]
			if a == p.Center {
				a, z = z, a
			}
			if z != p.Center {
				return ends, fmt.Errorf("terminal is not a measured track tip")
			}
			ends[1+i] = z
			ends[3*i] = a
		}
		if hits != 1 {
			return ends, fmt.Errorf("missing or duplicated track %s", id)
		}
	}
	return ends, nil
}

func smooth(a, p, z pcbmodel.Point) bool {
	length := pointDistance(a, p) * pointDistance(p, z)
	// 0.05 degrees accommodates endpoint rounding in existing copper.
	return length > 0 && ((p[0]-a[0])*(z[0]-p[0])+(p[1]-a[1])*(z[1]-p[1]))/length >= math.Cos(45.05*math.Pi/180)
}
func gapClear(b pcbmodel.Board, d Demand, selected []pcbrouting.JointCandidate, base pcbrouting.LayerSegmentClear, e tips) pcbrouting.LayerSegmentClear {
	return func(l int, a, z pcbrouting.Point) bool {
		if !base(l, a, z) {
			return false
		}
		if a == z {
			return true
		}
		if a == e[1] && !smooth(e[0], a, z) || z == e[2] && !smooth(a, z, e[3]) {
			return false
		}
		// Same-net copper is normally transparent to the router. Bridging a
		// break must not create shortcuts into unrelated parts of that net.
		for _, t := range b.Tracks {
			if t.Layer != l || t.Net != d.Net || t.ID == d.Gap.FromID || t.ID == d.Gap.ToID {
				continue
			}
			for i := 1; i < len(t.Points); i++ {
				if segmentDistance(a, z, t.Points[i-1], t.Points[i]) <= (t.Width+d.Width)/2 {
					return false
				}
			}
		}
		for _, v := range b.Vias {
			if v.Net == d.Net && pointSegmentDistance(v.At, a, z) <= (v.Diameter+d.Width)/2 {
				return false
			}
		}
		for _, c := range selected {
			for _, t := range c.Routes {
				if t.Net != d.Net || t.Layer != l {
					continue
				}
				for i := 1; i < len(t.Points); i++ {
					if segmentDistance(a, z, t.Points[i-1], t.Points[i]) <= (t.Width+d.Width)/2 {
						return false
					}
				}
			}
		}
		return true
	}
}

// Avoid tiny doglegs when the measured diagonal has a <=0.01 mil coordinate
// discrepancy. Check the actual straight segment, without moving either tip.
func measuredDiagonal(a, z pcbrouting.Point) bool {
	dx, dy := math.Abs(z[0]-a[0]), math.Abs(z[1]-a[1])
	return math.Abs(dx-dy) <= .01 && math.Abs(math.Atan2(dy, dx)-math.Pi/4) <= .05*math.Pi/180
}
func checkGap(ctx context.Context, b pcbmodel.Board, d Demand, selected []pcbrouting.JointCandidate, job pcbrouting.LayerRequest, base pcbrouting.LayerSegmentClear, via pcbrouting.ViaSiteClear, e tips, points []pcbrouting.Point) error {
	if len(points) < 2 || points[0] != e[1] || points[len(points)-1] != e[2] {
		return fmt.Errorf("gap endpoints changed")
	}
	if locked := d.Gap.Planned; locked != nil {
		if len(points) != len(locked) {
			return fmt.Errorf("fixed length plan changed")
		}
		for i, p := range locked {
			if p != points[i] {
				return fmt.Errorf("fixed length point changed")
			}
		}
	}
	if err := job.Validate(); err != nil {
		return err
	}
	total := 0.0
	for i := 1; i < len(points); i++ {
		segment := pointDistance(points[i-1], points[i])
		if err := ctx.Err(); err != nil {
			return err
		}
		total += segment
		// A centerline can be valid while its swept copper bridges a nearby
		// part of the same signal. Only consecutive segments may touch.
		a, z := points[i-1], points[i]
		if i > 1 && segmentDistance(a, z, e[0], e[1]) <= d.Width ||
			i < len(points)-1 && segmentDistance(a, z, e[2], e[3]) <= d.Width {
			return fmt.Errorf("gap intersects a retained end")
		}
		for j := 1; j < i-1; j++ {
			if segmentDistance(a, z, points[j-1], points[j]) <= d.Width {
				return fmt.Errorf("non-adjacent gap segments touch")
			}
		}
		if segment < 1 {
			return fmt.Errorf("sub-mil sliver at a trace gap")
		}
	}
	if extra := d.Gap.ExtraMil; extra > 0 && math.Abs(total-pointDistance(e[1], e[2])-extra) > .003 {
		return fmt.Errorf("length of gap does not match requested extension")
	}
	l := d.Layers[0]
	clear := gapClear(b, d, selected, base, e)
	if len(points) == 2 && measuredDiagonal(e[1], e[2]) {
		if !clear(l, e[1], e[2]) {
			return fmt.Errorf("measured diagonal is obstructed")
		}
		return ctx.Err()
	}
	return pcbrouting.CheckLayers(ctx, job, []pcbrouting.LayerLeg{{Layer: l, Points: points}}, nil, clear, via)
}

// A pair of 45 degree ramps of height h adds 2*(sqrt(2)-1)*h.
// Use the local trace axis so diagonal trunks get the same physical length.
// Try both sides and several distributions. Every corner and all surrounding
// copper are checked by the same joint router as an ordinary gap.
func extendedGaps(a, z pcbmodel.Point, width, extra float64) [][]pcbrouting.Point {
	dx, dy := z[0]-a[0], z[1]-a[1]
	if dx != 0 && dy != 0 && math.Abs(math.Abs(dx)-math.Abs(dy)) > 1e-7 {
		return nil
	}
	length := math.Hypot(dx, dy)
	if length < 1 {
		return nil
	}
	p := func(x, y float64) pcbmodel.Point {
		round := func(u float64) float64 { return math.Round(u*10000) / 10000 }
		return pcbmodel.Point{round(a[0] + (dx*x-dy*y)/length), round(a[1] + (dy*x+dx*y)/length)}
	}
	var result, sweep [][]pcbrouting.Point
	for _, n := range []int{1, 2, 3, 4, 6, 8} {
		h := extra / (2 * (math.Sqrt2 - 1) * float64(n))
		land := math.Max(width*2, 4)
		space := length - float64(n)*(2*h+land) - float64(n-1)*land - 2*land
		if space < 0 || h < 1 || math.Sqrt2*h <= width-0.0002 {
			continue
		}
		// A long run may have only one short free pocket between vias.
		// Test the original five sites first, then sweep in both directions.
		portions := []float64{.5, .15, .85, 0, 1}
		steps := minInt(64, int(math.Ceil(space/math.Max(width, 4))))
		for k := 1; k < steps; k++ {
			if k*2 != steps && k*20 != steps*3 && k*20 != steps*17 {
				portions = append(portions, float64(k)/float64(steps))
			}
		}
		for site, portion := range portions {
			for _, sign := range []float64{1, -1} {
				start := land + space*portion
				path := []pcbmodel.Point{a}
				for i := 0; i < n; i++ {
					path = append(path, p(start, 0), p(start+h, sign*h), p(start+h+land, sign*h), p(start+2*h+land, 0))
					start += 2*h + 2*land
				}
				if site < 5 {
					result = append(result, append(path, z))
				} else {
					sweep = append(sweep, append(path, z))
				}
			}
		}
	}
	return append(result, sweep...)
}

// A tall folded path gives more length per unit of available straight run.
// Each fold has four 45 degree bevels, two returns and a flat crest. If
// b is the bevel's projection and h is the straight portion of one return,
// its excess over the replaced span is 4*(sqrt(2)-1)*b + 2*h.
// Quantize in local coordinates so diagonal trunks stay on the editor
// grid. Round cumulative heights to avoid per-fold length drift.
func foldedGaps(a, z pcbmodel.Point, width, extra, limit float64) [][]pcbrouting.Point {
	dx, dy := z[0]-a[0], z[1]-a[1]
	if dx != 0 && dy != 0 && math.Abs(math.Abs(dx)-math.Abs(dy)) > 1e-7 {
		return nil
	}
	length := math.Hypot(dx, dy)
	if length < 1 || limit <= 0 {
		return nil
	}
	unit := 1.0
	if dx != 0 && dy != 0 {
		unit = math.Sqrt2
	}
	snap := func(n float64) float64 { return unit * math.Round(n*10000/unit) / 10000 }
	point := func(x, y float64) pcbmodel.Point {
		r := func(v float64) float64 { return math.Round(v*10000) / 10000 }
		return pcbmodel.Point{r(a[0] + (dx*x-dy*y)/length), r(a[1] + (dy*x+dx*y)/length)}
	}
	bevel := snap(math.Max(width, 3))
	flat := snap(math.Max(3*width, 10))
	pitch := 4*bevel + 2*flat
	var primary, secondary [][]pcbrouting.Point
	for count := 1; count <= 16; count++ {
		n := float64(count)
		space := length - n*pitch - flat
		rise := extra/(2*n) - 2*(math.Sqrt2-1)*bevel
		if space < 0 || rise < width+.001 {
			break
		}
		if rise+2*bevel > limit {
			continue
		}
		fractions := []float64{.5, 0, 1, .25, .75}
		steps := minInt(32, int(math.Ceil(space/flat)))
		for j := 1; j < steps; j++ {
			if j*4%steps != 0 {
				fractions = append(fractions, float64(j)/float64(steps))
			}
		}
		for k, f := range fractions {
			if space < .0002 && k != 0 {
				break
			}
			for _, dir := range []float64{1, -1} {
				s := flat + snap(space*f)
				path := []pcbmodel.Point{a}
				for j := 0; j < count; j++ {
					h := snap(float64(j+1)*rise) - snap(float64(j)*rise)
					top := dir * (h + 2*bevel)
					path = append(path, point(s, 0), point(s+bevel, dir*bevel), point(s+bevel, top-dir*bevel),
						point(s+2*bevel, top), point(s+2*bevel+flat, top), point(s+3*bevel+flat, top-dir*bevel),
						point(s+3*bevel+flat, dir*bevel), point(s+4*bevel+flat, 0))
					s += pitch
				}
				if k < 5 {
					primary = append(primary, append(path, z))
				} else {
					secondary = append(secondary, append(path, z))
				}
			}
		}
	}
	return append(primary, secondary...)
}

func routeGap(ctx context.Context, b pcbmodel.Board, d Demand, selected []pcbrouting.JointCandidate, job pcbrouting.LayerRequest, base pcbrouting.LayerSegmentClear, via pcbrouting.ViaSiteClear, remaining int) ([]pcbrouting.JointCandidate, int, string, error) {
	e, err := gapEnds(b, d)
	if err != nil {
		return nil, 0, "invalid-tips", err
	}
	job.MaxStates = minInt(job.MaxStates, remaining)
	a, z := e[1], e[2]
	dx, dy := z[0]-a[0], z[1]-a[1]
	diag := math.Min(math.Abs(dx), math.Abs(dy))
	vx, vy := math.Copysign(diag, dx), math.Copysign(diag, dy)
	trials := [][]pcbrouting.Point{{a, z}}
	if diag > 0 && math.Abs(math.Abs(dx)-math.Abs(dy)) >= 1 {
		trials = append(trials, []pcbrouting.Point{a, {a[0] + vx, a[1] + vy}, z}, []pcbrouting.Point{a, {z[0] - vx, z[1] - vy}, z}, pcbrouting.Direct45(a, z))
	}
	// A previously solved interval is a constraint, not a shortcut around
	// verification. Test the entire path against this board and its peers.
	if d.Gap.Planned != nil {
		trials = [][]pcbrouting.Point{d.Gap.Planned}
	} else if d.Gap.ExtraMil > 0 {
		trials = extendedGaps(a, z, d.Width, d.Gap.ExtraMil)
		trials = append(trials, foldedGaps(a, z, d.Width, d.Gap.ExtraMil, job.MaxDetour)...)
	}
	found := func(path []pcbrouting.Point) pcbrouting.JointCandidate {
		return pcbrouting.JointCandidate{DemandID: d.ID, Routes: []pcbrouting.LayerRoute{{ID: d.ID + "-r0", Net: d.Net, Layer: d.Layers[0], Width: d.Width, Points: path}}}
	}
	var out []pcbrouting.JointCandidate
	used := 0
	for _, p := range trials {
		if err := ctx.Err(); err != nil {
			return nil, used, "canceled", err
		}
		if used >= job.MaxStates {
			return out, used, "state-budget", nil
		}
		used++
		if checkGap(ctx, b, d, selected, job, base, via, e, p) == nil {
			out = append(out, found(p))
			if len(out) >= 8 {
				break
			}
		}
	}
	if d.Gap.ExtraMil > 0 {
		return out, used, "", nil
	}
	if len(out) > 0 {
		return out, used, "", nil
	}
	job.MaxStates -= used
	if job.MaxStates <= 0 {
		return nil, used, "state-budget", nil
	}
	r, err := pcbrouting.SolveLayers(ctx, job, gapClear(b, d, selected, base, e), via)
	used += r.States
	if err != nil || r.Reason == "state-budget" || r.Reason == "grid-limit" {
		return nil, used, r.Reason, err
	}
	if r.Status == pcbrouting.Found && len(r.Legs) == 1 && checkGap(ctx, b, d, selected, job, base, via, e, r.Legs[0].Points) == nil {
		out = append(out, found(r.Legs[0].Points))
	}
	return out, used, "", nil
}

// With every path specified there is no route-order search to perform.
// Keep the upstream joint checker and all downstream placement, reservation
// and metric checks. Charge at least one state per stroke.
func checkPlannedSet(ctx context.Context, b pcbmodel.Board, req RoutingRequest, jr pcbrouting.JointRequest, demands map[string]Demand) (pcbrouting.JointResult, bool, error) {
	var result pcbrouting.JointResult
	if len(b.Stackup.Copper) <= 2 || len(req.Demands) == 0 {
		return result, false, nil
	}
	for _, d := range req.Demands {
		if d.Gap == nil || d.Gap.Planned == nil {
			return result, false, nil
		}
	}
	result.Status = pcbrouting.Incomplete
	choices := make([]pcbrouting.JointCandidate, 0, len(req.Demands))
	for _, d := range req.Demands {
		if _, err := gapEnds(b, d); err != nil {
			return result, true, err
		}
		cost := len(d.Gap.Planned) - 1
		if result.States+cost > jr.MaxStates {
			result.States = jr.MaxStates
			result.Exhausted = true
			result.Reason = "state-budget"
			return result, true, nil
		}
		result.States += cost
		choices = append(choices, pcbrouting.JointCandidate{DemandID: d.ID, Routes: []pcbrouting.LayerRoute{{
			ID: d.ID + "-r0", Net: d.Net, Layer: d.Layers[0], Width: d.Width, Points: d.Gap.Planned,
		}}})
	}
	if err := pcbrouting.CheckJoint(ctx, jr, choices, routeChecker(b, req, demands)); err != nil {
		if ctx.Err() != nil {
			return result, true, ctx.Err()
		}
		result.Reason = err.Error()
		return result, true, nil
	}
	result.Status = pcbrouting.Found
	result.Selected = choices
	return result, true, nil
}
