// The player turns the camera round a point by dragging the mouse and zooms with the wheel (Roar 3D "orbit").
using UnityEngine;
#if ENABLE_INPUT_SYSTEM && !ENABLE_LEGACY_INPUT_MANAGER
using UnityEngine.InputSystem;
#endif

namespace RoarEngine
{
    public class RoarOrbit3D : MonoBehaviour
    {
        public Vector3 look;
        public float speed = 0.3f;
        float yaw, pitch, distance;

        void Start()
        {
            Vector3 d = transform.position - look;
            distance = d.magnitude;
            yaw = Mathf.Atan2(-d.x, -d.z) * Mathf.Rad2Deg;
            pitch = Mathf.Asin(Mathf.Clamp(d.y / Mathf.Max(0.001f, distance), -1f, 1f)) * Mathf.Rad2Deg;
        }

        void LateUpdate()
        {
            Vector2 move = Vector2.zero;
            float wheel = 0f;
#if ENABLE_INPUT_SYSTEM && !ENABLE_LEGACY_INPUT_MANAGER
            var m = Mouse.current;
            if (m != null)
            {
                if (m.leftButton.isPressed) move = m.delta.ReadValue();
                wheel = m.scroll.ReadValue().y / 120f;
            }
#else
            if (Input.GetMouseButton(0)) move = new Vector2(Input.GetAxis("Mouse X"), Input.GetAxis("Mouse Y")) * 10f;
            wheel = Input.mouseScrollDelta.y;
#endif
            yaw += move.x * speed;
            pitch = Mathf.Clamp(pitch - move.y * speed, -5f, 85f);
            distance = Mathf.Clamp(distance * (1f - wheel * 0.1f), 1f, 200f);
            Quaternion q = Quaternion.Euler(pitch, yaw, 0f);
            transform.position = look + q * new Vector3(0f, 0f, -distance);
            transform.LookAt(look);
        }
    }
}
