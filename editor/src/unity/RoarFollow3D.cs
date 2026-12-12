// The camera follows an object and keeps the same distance (Roar 3D "Follows an object").
using UnityEngine;

namespace RoarEngine
{
    public class RoarFollow3D : MonoBehaviour
    {
        public Transform target;
        public float smooth = 6f;
        Vector3 offset;

        void Start() { if (target != null) offset = transform.position - target.position; }

        void LateUpdate()
        {
            if (target == null) return;
            transform.position = Vector3.Lerp(transform.position, target.position + offset, 1f - Mathf.Exp(-smooth * Time.deltaTime));
            transform.LookAt(target.position);
        }
    }
}
