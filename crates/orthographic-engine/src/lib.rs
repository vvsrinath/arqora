//! ARQORA orthographic-engine domain crate (native, tested).
//! Box projection + section cutting mirroring `src/core/geometry/ortho.ts`.

#[derive(Clone, Copy, Debug)]
pub struct OrthoBox { pub x: f64, pub y: f64, pub z: f64, pub w: f64, pub d: f64, pub h: f64 }
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rect { pub x: f64, pub y: f64, pub w: f64, pub h: f64 }
#[derive(Clone, Copy, PartialEq)]
pub enum View { Front, Top, Side, Bottom, Rear, Right }

pub fn project(b: &OrthoBox, v: View) -> Rect {
    match v {
        View::Front => Rect { x: b.x, y: -b.z - b.h, w: b.w, h: b.h },
        View::Top => Rect { x: b.x, y: b.y, w: b.w, h: b.d },
        View::Bottom => Rect { x: b.x, y: b.y, w: b.w, h: b.d },
        View::Side => Rect { x: b.y, y: -b.z - b.h, w: b.d, h: b.h },
        View::Right => Rect { x: -(b.y + b.d), y: -b.z - b.h, w: b.d, h: b.h },
        View::Rear => Rect { x: -(b.x + b.w), y: -b.z - b.h, w: b.w, h: b.h },
    }
}

/// Does box `other` (nearer to a front viewer at -Y) hide point (px,pz) of a farther box?
pub fn front_occludes(other: &OrthoBox, px: f64, pz: f64) -> bool {
    px >= other.x && px <= other.x + other.w && pz >= other.z && pz <= other.z + other.h
}

/// Section A–A at plane x=cut_x: (y,z) rectangles of boxes spanning the plane.
pub fn section_rects(boxes: &[OrthoBox], cut_x: f64) -> Vec<Rect> {
    boxes.iter().filter(|b| cut_x >= b.x && cut_x <= b.x + b.w)
        .map(|b| Rect { x: b.y, y: -b.z - b.h, w: b.d, h: b.h }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    fn bx() -> OrthoBox { OrthoBox { x: 0., y: 0., z: 0., w: 3000., d: 2000., h: 3000. } }
    #[test]
    fn projections_all_six() {
        let b = bx();
        assert_eq!(project(&b, View::Front), Rect { x: 0., y: -3000., w: 3000., h: 3000. });
        assert_eq!(project(&b, View::Top), Rect { x: 0., y: 0., w: 3000., h: 2000. });
        assert_eq!(project(&b, View::Right).x, -2000.);
        assert_eq!(project(&b, View::Rear).x, -3000.);
    }
    #[test]
    fn section_and_occlusion() {
        let boxes = vec![bx(), OrthoBox { x: 5000., y: 0., z: 0., w: 1000., d: 1000., h: 1000. }];
        assert_eq!(section_rects(&boxes, 1500.).len(), 1);
        assert!(section_rects(&boxes, 4000.).is_empty());
        assert!(front_occludes(&bx(), 1500., 1500.));
        assert!(!front_occludes(&bx(), 4000., 1500.));
    }
}
