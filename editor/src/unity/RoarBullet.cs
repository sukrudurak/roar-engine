// Roar behaviours for Unity: the same ready-made behaviours as Roar Engine.
using UnityEngine;

namespace RoarEngine
{
    /// <summary>Fly in a straight line; removed when it hits something or leaves the screen.</summary>
    [RequireComponent(typeof(Rigidbody2D))]
    public class RoarBullet : MonoBehaviour
    {
        public float speed = 400f;
        [Tooltip("Direction in degrees (Roar: 0 = right, 90 = down)")] public float angle = 0f;
        public bool bounce = false;
        Rigidbody2D body;

        void Start()
        {
            body = GetComponent<Rigidbody2D>();
            body.gravityScale = 0f;
            float a = -angle * Mathf.Deg2Rad;
            body.linearVelocity = new Vector2(Mathf.Cos(a), Mathf.Sin(a)) * speed / Roar.PixelsPerUnit;
        }

        void OnCollisionEnter2D(Collision2D hit)
        {
            if (!bounce) Destroy(gameObject);
        }

        void Update()
        {
            var o = GetComponent<RoarObject>();
            if (o != null && Roar.OffScreen(o)) Destroy(gameObject);
        }
    }
}
