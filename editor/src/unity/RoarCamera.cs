// Roar behaviours for Unity: the same ready-made behaviours as Roar Engine.
using UnityEngine;

namespace RoarEngine
{
    /// <summary>The Roar camera: follows an object and can shake.</summary>
    public class RoarCamera : MonoBehaviour
    {
        public Transform follow;
        [Range(0f, 1f)] public float smooth = 0.12f;
        float shakeTime, shakePower;

        public void Shake(float power) { shakePower = power; shakeTime = 0.25f; }

        void LateUpdate()
        {
            var p = transform.position;
            if (follow != null)
            {
                float k = 1f - Mathf.Pow(1f - smooth, Time.deltaTime * 60f);
                p.x = Mathf.Lerp(p.x, follow.position.x, k);
                p.y = Mathf.Lerp(p.y, follow.position.y, k);
            }
            transform.position = new Vector3(p.x, p.y, -10f);
            if (shakeTime > 0f)
            {
                shakeTime -= Time.deltaTime;
                transform.position += (Vector3)(Random.insideUnitCircle * shakePower);
            }
        }
    }
}
