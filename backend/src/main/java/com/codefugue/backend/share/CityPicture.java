package com.codefugue.backend.share;

import com.codefugue.backend.compose.AnalysisCache;
import com.codefugue.backend.compose.FileNode;

import java.awt.Color;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * A small isometric picture of a repo's Code City for link previews and README badges, drawn on the server
 * from its cached analysis (no browser needed). Like the app: one district per folder, one building per file,
 * taller for more lines, coloured from teal (simple) through indigo to pink (branch-heavy).
 */
final class CityPicture {

    /** One building's three visible faces, already projected to picture coordinates (y down). */
    record Face(double[] xs, double[] ys, Color color) {
    }

    private static final Color[] RAMP = {new Color(0x2ec4b6), new Color(0x6d7cff), new Color(0xff5cb4)};
    static final Color PLATE = new Color(0x1d2033);
    private static final double COS = Math.cos(Math.PI / 6), SIN = Math.sin(Math.PI / 6);

    private CityPicture() {
    }

    private record Box(double x, double z, double w, double d, double h, Color color) {
    }

    /** One building to draw: its file, how many lines tall and its colour. */
    record Item(String path, String dir, double loc, Color color) {
    }

    /**
     * Faces to draw in order (back to front), fitted into a box of the given size.
     *
     * @param maxFiles draw at most this many of the largest files (small pictures stay readable)
     */
    static List<Face> faces(AnalysisCache.Snapshot snap, double width, double height, int maxFiles) {
        return frames(List.of(items(snap, maxFiles, null)), width, height).getFirst();
    }

    /** The largest files of a snapshot as buildings, coloured by complexity (or by {@code colour} when given). */
    static List<Item> items(AnalysisCache.Snapshot snap, int maxFiles, java.util.function.Function<FileNode, Color> colour) {
        List<FileNode> files = new ArrayList<>(snap.nodes());
        files.sort(Comparator.comparingInt(FileNode::loc).reversed().thenComparing(FileNode::path));
        if (files.size() > maxFiles) files = files.subList(0, maxFiles);
        double maxDensity = 0.001;
        for (FileNode f : files) maxDensity = Math.max(maxDensity, density(f));
        List<Item> out = new ArrayList<>();
        for (FileNode f : files) {
            out.add(new Item(f.path(), f.directory(), f.loc(), colour != null ? colour.apply(f) : ramp(Math.min(1, density(f) / maxDensity))));
        }
        return out;
    }

    /**
     * Several pictures of the same city (an animation): every frame must list the same files in the same order;
     * only their heights and colours change. All frames share one scale, so nothing jumps between them.
     */
    static List<List<Face>> frames(List<List<Item>> frames, double width, double height) {
        double maxLoc = 1;
        for (List<Item> f : frames) for (Item i : f) maxLoc = Math.max(maxLoc, i.loc());
        List<List<Face>> raw = new ArrayList<>();
        double minX = Double.MAX_VALUE, maxX = -Double.MAX_VALUE, minY = Double.MAX_VALUE, maxY = -Double.MAX_VALUE;
        for (List<Item> f : frames) {
            List<Face> faces = new ArrayList<>();
            for (Box b : boxes(f, maxLoc)) faces.addAll(project(b));
            for (Face face : faces) {
                for (double v : face.xs()) {
                    minX = Math.min(minX, v);
                    maxX = Math.max(maxX, v);
                }
                for (double v : face.ys()) {
                    minY = Math.min(minY, v);
                    maxY = Math.max(maxY, v);
                }
            }
            raw.add(faces);
        }
        List<List<Face>> out = new ArrayList<>();
        for (List<Face> f : raw) out.add(fit(f, width, height, minX, maxX, minY, maxY));
        return out;
    }

    /** Districts (top two folders, biggest first) in rows; buildings on a grid inside each; back to front. */
    private static List<Box> boxes(List<Item> items, double maxLoc) {
        Map<String, List<Item>> groups = new LinkedHashMap<>();
        for (Item i : items) groups.computeIfAbsent(group(i.dir()), k -> new ArrayList<>()).add(i);
        List<List<Item>> districts = new ArrayList<>(groups.values());
        districts.sort(Comparator.comparingInt((List<Item> l) -> l.size()).reversed());

        List<Box> boxes = new ArrayList<>();
        int perRow = (int) Math.ceil(Math.sqrt(districts.size()));
        double cursorX = 0, cursorZ = 0, rowDepth = 0;
        int inRow = 0;
        for (List<Item> d : districts) {
            int cols = (int) Math.ceil(Math.sqrt(d.size()));
            int rows = (int) Math.ceil(d.size() / (double) cols);
            double dw = cols * 1.4 + 0.6, dd = rows * 1.4 + 0.6;
            boxes.add(new Box(cursorX, cursorZ, dw, dd, 0.12, PLATE));
            for (int i = 0; i < d.size(); i++) {
                Item it = d.get(i);
                double h = it.loc() <= 0 ? 0.001 : 0.5 + 6.5 * Math.sqrt(it.loc() / maxLoc);
                boxes.add(new Box(cursorX + 0.5 + (i % cols) * 1.4, cursorZ + 0.5 + (i / cols) * 1.4, 1, 1, h, it.color()));
            }
            rowDepth = Math.max(rowDepth, dd);
            cursorX += dw + 1.2;
            if (++inRow == perRow) {
                inRow = 0;
                cursorX = 0;
                cursorZ += rowDepth + 1.2;
                rowDepth = 0;
            }
        }
        // Painter's order: from the back (small x+z) to the front; plates before the buildings on them.
        boxes.sort(Comparator.comparingDouble((Box b) -> b.color() == PLATE ? -1e9 + b.x() + b.z() : b.x() + b.w() / 2 + b.z() + b.d() / 2));
        return boxes;
    }

    static String group(String dir) {
        if (dir == null || dir.isEmpty()) return "(root)";
        String[] parts = dir.split("/");
        return parts.length > 1 ? parts[0] + "/" + parts[1] : parts[0];
    }

    static double density(FileNode f) {
        return f.complexity() / (double) Math.max(20, f.loc());
    }

    static Color ramp(double t) {
        double x = Math.max(0, Math.min(1, t)) * (RAMP.length - 1);
        int i = Math.min(RAMP.length - 2, (int) x);
        double k = x - i;
        Color a = RAMP[i], b = RAMP[i + 1];
        return new Color((int) (a.getRed() + (b.getRed() - a.getRed()) * k), (int) (a.getGreen() + (b.getGreen() - a.getGreen()) * k),
                (int) (a.getBlue() + (b.getBlue() - a.getBlue()) * k));
    }

    private static double sx(double x, double z) {
        return (x - z) * COS;
    }

    private static double sy(double x, double z, double y) {
        return (x + z) * SIN - y;
    }

    private static List<Face> project(Box b) {
        double x0 = b.x(), x1 = b.x() + b.w(), z0 = b.z(), z1 = b.z() + b.d(), h = b.h();
        Color c = b.color();
        // Top, the face towards +z (left on screen) and the face towards +x (right on screen).
        Face top = new Face(new double[]{sx(x0, z0), sx(x1, z0), sx(x1, z1), sx(x0, z1)},
                new double[]{sy(x0, z0, h), sy(x1, z0, h), sy(x1, z1, h), sy(x0, z1, h)}, shade(c, 1.15));
        Face left = new Face(new double[]{sx(x0, z1), sx(x1, z1), sx(x1, z1), sx(x0, z1)},
                new double[]{sy(x0, z1, h), sy(x1, z1, h), sy(x1, z1, 0), sy(x0, z1, 0)}, shade(c, 0.62));
        Face right = new Face(new double[]{sx(x1, z0), sx(x1, z1), sx(x1, z1), sx(x1, z0)},
                new double[]{sy(x1, z0, h), sy(x1, z1, h), sy(x1, z1, 0), sy(x1, z0, 0)}, shade(c, 0.82));
        return List.of(left, right, top);
    }

    private static Color shade(Color c, double k) {
        return new Color((int) Math.min(255, c.getRed() * k), (int) Math.min(255, c.getGreen() * k), (int) Math.min(255, c.getBlue() * k));
    }

    /** Scales and centres the picture (whose bounds are given) into width × height. */
    private static List<Face> fit(List<Face> faces, double width, double height, double minX, double maxX, double minY, double maxY) {
        double s = Math.min(width / Math.max(1e-6, maxX - minX), height / Math.max(1e-6, maxY - minY));
        double ox = (width - (maxX - minX) * s) / 2 - minX * s, oy = (height - (maxY - minY) * s) / 2 - minY * s;
        List<Face> out = new ArrayList<>(faces.size());
        for (Face f : faces) {
            double[] xs = new double[f.xs().length], ys = new double[f.ys().length];
            for (int i = 0; i < xs.length; i++) {
                xs[i] = f.xs()[i] * s + ox;
                ys[i] = f.ys()[i] * s + oy;
            }
            out.add(new Face(xs, ys, f.color()));
        }
        return out;
    }

    /** The faces as SVG polygons, offset by (dx, dy). */
    static String svg(List<Face> faces, double dx, double dy) {
        StringBuilder sb = new StringBuilder();
        for (Face f : faces) {
            sb.append("<polygon points=\"");
            for (int i = 0; i < f.xs().length; i++) {
                if (i > 0) sb.append(' ');
                sb.append(String.format(Locale.ROOT, "%.1f,%.1f", f.xs()[i] + dx, f.ys()[i] + dy));
            }
            sb.append(String.format(Locale.ROOT, "\" fill=\"#%06x\"/>", f.color().getRGB() & 0xffffff));
        }
        return sb.toString();
    }
}
