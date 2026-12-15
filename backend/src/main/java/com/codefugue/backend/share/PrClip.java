package com.codefugue.backend.share;

import com.codefugue.backend.compose.AnalysisCache;
import com.codefugue.backend.compose.FileNode;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageTypeSpecifier;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.metadata.IIOMetadata;
import javax.imageio.metadata.IIOMetadataNode;
import javax.imageio.stream.ImageOutputStream;
import java.awt.Color;
import java.awt.Font;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.geom.Path2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * A short looping clip (animated GIF) of what a pull request does to a repo's Code City, for the pull request
 * bot's comment: unchanged files dim, changed files light up in signal yellow and grow or shrink to their new
 * size, new files rise from the ground in green, deleted files sink in red.
 */
public final class PrClip {

    /** One changed file, as GitHub reports it. */
    public record Change(String path, String status, int additions, int deletions) {
    }

    static final int W = 800, H = 420;
    private static final Color SIGNAL = new Color(0xf5c518);
    private static final Color ADDED = new Color(0x4ade80);
    private static final Color REMOVED = new Color(0xf87171);
    private static final Color DIM = new Color(0x3a3f5c);
    private static final int GROW_FRAMES = 14, HOLD_FRAMES = 10;

    private PrClip() {
    }

    /** The frames' buildings: the city before the change, animating to the city after it. */
    static List<List<CityPicture.Item>> frames(AnalysisCache.Snapshot snap, List<Change> changes) {
        Map<String, Change> byPath = new HashMap<>();
        for (Change c : changes) byPath.put(c.path(), c);
        List<CityPicture.Item> before = new ArrayList<>(CityPicture.items(snap, 120, f -> byPath.containsKey(f.path()) ? SIGNAL : DIM));
        List<double[]> fromTo = new ArrayList<>();
        for (CityPicture.Item it : before) {
            Change c = byPath.get(it.path());
            double after = c == null ? it.loc() : "removed".equals(c.status()) ? 0 : Math.max(1, it.loc() + c.additions() - c.deletions());
            fromTo.add(new double[]{it.loc(), after});
        }
        // Files the pull request adds aren't in the city yet: they rise from the ground.
        java.util.Set<String> known = new java.util.HashSet<>();
        for (FileNode n : snap.nodes()) known.add(n.path());
        for (Change c : changes) {
            if (known.contains(c.path()) || "removed".equals(c.status()) || before.size() >= 160) continue;
            String dir = c.path().contains("/") ? c.path().substring(0, c.path().lastIndexOf('/')) : "";
            before.add(new CityPicture.Item(c.path(), dir, 0, ADDED));
            fromTo.add(new double[]{0, Math.max(5, c.additions())});
        }
        List<List<CityPicture.Item>> frames = new ArrayList<>();
        for (int f = 0; f < GROW_FRAMES + HOLD_FRAMES; f++) {
            double t = Math.min(1, f / (double) (GROW_FRAMES - 1));
            double e = t * t * (3 - 2 * t);
            List<CityPicture.Item> items = new ArrayList<>();
            for (int i = 0; i < before.size(); i++) {
                CityPicture.Item it = before.get(i);
                double[] ft = fromTo.get(i);
                Change c = byPath.get(it.path());
                Color col = it.color();
                if (c != null && "removed".equals(c.status())) col = REMOVED;
                items.add(new CityPicture.Item(it.path(), it.dir(), ft[0] + (ft[1] - ft[0]) * e, col));
            }
            frames.add(items);
        }
        return frames;
    }

    /** The animated GIF (loops forever). */
    public static byte[] gif(AnalysisCache.Snapshot snap, List<Change> changes, String title) throws Exception {
        List<List<CityPicture.Face>> pictures = CityPicture.frames(frames(snap, changes), W - 80, H - 110);
        int adds = 0, dels = 0;
        for (Change c : changes) {
            adds += c.additions();
            dels += c.deletions();
        }
        String caption = changes.size() + (changes.size() == 1 ? " file" : " files") + " changed, +" + adds + " −" + dels;

        ImageWriter writer = ImageIO.getImageWritersByFormatName("gif").next();
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ImageOutputStream out = ImageIO.createImageOutputStream(bytes)) {
            writer.setOutput(out);
            writer.prepareWriteSequence(null);
            for (int i = 0; i < pictures.size(); i++) {
                BufferedImage img = new BufferedImage(W, H, BufferedImage.TYPE_INT_RGB);
                Graphics2D g = img.createGraphics();
                g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
                g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
                g.setColor(new Color(0x0c0d14));
                g.fillRect(0, 0, W, H);
                for (CityPicture.Face f : pictures.get(i)) {
                    Path2D p = new Path2D.Double();
                    for (int k = 0; k < f.xs().length; k++) {
                        if (k == 0) p.moveTo(f.xs()[k] + 40, f.ys()[k] + 90);
                        else p.lineTo(f.xs()[k] + 40, f.ys()[k] + 90);
                    }
                    p.closePath();
                    g.setColor(f.color());
                    g.fill(p);
                }
                g.setColor(Color.WHITE);
                g.setFont(fit(g, title, 26, W - 60));
                g.drawString(title, 30, 42);
                g.setColor(SIGNAL);
                g.setFont(new Font(Font.SANS_SERIF, Font.PLAIN, 18));
                g.drawString(caption, 30, 72);
                g.dispose();
                int delay = i == pictures.size() - 1 ? 250 : 12; // hundredths of a second
                writer.writeToSequence(new IIOImage(img, null, metadata(writer, img, delay, i == 0)), null);
            }
            writer.endWriteSequence();
        } finally {
            writer.dispose();
        }
        return bytes.toByteArray();
    }

    private static Font fit(Graphics2D g, String text, int max, int width) {
        for (int size = max; size > 12; size--) {
            Font f = new Font(Font.SANS_SERIF, Font.BOLD, size);
            if (g.getFontMetrics(f).stringWidth(text) <= width) return f;
        }
        return new Font(Font.SANS_SERIF, Font.BOLD, 12);
    }

    private static IIOMetadata metadata(ImageWriter writer, BufferedImage img, int delay, boolean first) throws Exception {
        ImageWriteParam param = writer.getDefaultWriteParam();
        IIOMetadata meta = writer.getDefaultImageMetadata(ImageTypeSpecifier.createFromRenderedImage(img), param);
        String format = meta.getNativeMetadataFormatName();
        IIOMetadataNode root = (IIOMetadataNode) meta.getAsTree(format);
        IIOMetadataNode gce = child(root, "GraphicControlExtension");
        gce.setAttribute("disposalMethod", "none");
        gce.setAttribute("userInputFlag", "FALSE");
        gce.setAttribute("transparentColorFlag", "FALSE");
        gce.setAttribute("delayTime", Integer.toString(delay));
        gce.setAttribute("transparentColorIndex", "0");
        if (first) {
            IIOMetadataNode apps = child(root, "ApplicationExtensions");
            IIOMetadataNode app = new IIOMetadataNode("ApplicationExtension");
            app.setAttribute("applicationID", "NETSCAPE");
            app.setAttribute("authenticationCode", "2.0");
            app.setUserObject(new byte[]{1, 0, 0}); // loop forever
            apps.appendChild(app);
        }
        meta.setFromTree(format, root);
        return meta;
    }

    private static IIOMetadataNode child(IIOMetadataNode root, String name) {
        for (int i = 0; i < root.getLength(); i++) {
            if (root.item(i).getNodeName().equalsIgnoreCase(name)) return (IIOMetadataNode) root.item(i);
        }
        IIOMetadataNode node = new IIOMetadataNode(name);
        root.appendChild(node);
        return node;
    }
}
