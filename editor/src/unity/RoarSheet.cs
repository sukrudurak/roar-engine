// Roar behaviours for Unity: the same ready-made behaviours as Roar Engine.
using UnityEngine;

namespace RoarEngine
{
}

namespace RoarEngine
{
    /// <summary>Plays sprite-sheet frames in a loop.</summary>
    public class RoarSheet : MonoBehaviour
    {
        public Sprite[] frames = new Sprite[0];
        public float fps = 10f;
        float t;
        void Update()
        {
            if (frames.Length < 2) return;
            t += Time.deltaTime * fps;
            GetComponent<SpriteRenderer>().sprite = frames[(int)t % frames.Length];
        }
    }
}
