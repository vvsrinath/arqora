//! ARQORA sketch-tracer domain crate (native, tested).
//! Path-reconstruction helpers mirroring the shipped TS/WASM tracer:
//! Chaikin smoothing (pencil), Douglas–Peucker simplification, join-at-endpoints.

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Pt { pub x: f64, pub y: f64 }

pub fn chaikin(pts: &[Pt], iterations: usize) -> Vec<Pt> {
    if pts.len() < 3 { return pts.to_vec(); }
    let mut out = pts.to_vec();
    for _ in 0..iterations {
        let mut next = vec![out[0]];
        for w in out.windows(2) {
            let (a, b) = (w[0], w[1]);
            next.push(Pt { x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
            next.push(Pt { x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
        }
        next.push(*out.last().unwrap());
        out = next;
    }
    out
}

fn seg_dist(p: Pt, a: Pt, b: Pt) -> f64 {
    let (dx, dy) = (b.x - a.x, b.y - a.y);
    let l2 = dx * dx + dy * dy;
    if l2 == 0.0 { return ((p.x - a.x).powi(2) + (p.y - a.y).powi(2)).sqrt(); }
    let t = (((p.x - a.x) * dx + (p.y - a.y) * dy) / l2).clamp(0.0, 1.0);
    let (cx, cy) = (a.x + t * dx, a.y + t * dy);
    ((p.x - cx).powi(2) + (p.y - cy).powi(2)).sqrt()
}

pub fn douglas_peucker(pts: &[Pt], eps: f64) -> Vec<Pt> {
    if pts.len() < 3 { return pts.to_vec(); }
    let (a, b) = (pts[0], pts[pts.len() - 1]);
    let (mut maxd, mut idx) = (-1f64, 0usize);
    for i in 1..pts.len() - 1 { let d = seg_dist(pts[i], a, b); if d > maxd { maxd = d; idx = i; } }
    if maxd > eps {
        let mut l = douglas_peucker(&pts[..=idx], eps);
        let r = douglas_peucker(&pts[idx..], eps);
        l.pop();
        l.extend(r);
        l
    } else { vec![a, b] }
}

/// Join two paths at chosen endpoints (`end_a/end_b`: true = path end, false = start).
pub fn join_at_endpoints(a: &[Pt], a_at_end: bool, b: &[Pt], b_at_end: bool) -> Vec<Pt> {
    let mut av: Vec<Pt> = a.to_vec();
    let mut bv: Vec<Pt> = b.to_vec();
    if !a_at_end { av.reverse(); }
    if b_at_end { bv.reverse(); }
    av.extend(bv);
    av
}

#[cfg(test)]
mod tests {
    use super::*;
    fn p(x: f64, y: f64) -> Pt { Pt { x, y } }
    #[test]
    fn chaikin_preserves_endpoints() {
        let out = chaikin(&[p(0., 0.), p(100., 0.), p(100., 100.)], 2);
        assert_eq!(out.first().unwrap(), &p(0., 0.));
        assert_eq!(out.last().unwrap(), &p(100., 100.));
        assert!(out.len() > 5);
    }
    #[test]
    fn dp_simplifies_nearly_straight() {
        let out = douglas_peucker(&[p(0., 0.), p(50., 1.), p(100., 0.)], 5.0);
        assert_eq!(out.len(), 2);
    }
    #[test]
    fn join_orients_chosen_ends() {
        let m = join_at_endpoints(&[p(0., 0.), p(100., 0.)], true, &[p(300., 0.), p(200., 0.)], true);
        assert_eq!(m, vec![p(0., 0.), p(100., 0.), p(200., 0.), p(300., 0.)]);
    }
}
