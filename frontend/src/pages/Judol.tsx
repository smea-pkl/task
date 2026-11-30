import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import {
  Button,
  Card,
  Field,
  HStack,
  Input,
  Stack,
  Text,
  VStack,
} from "@chakra-ui/react";
import Layout from "@/layout/Layout";
import { userClient } from "@/lib/user-client";
import { toaster } from "@/components/ui/toaster";
import { ConnectError } from "@connectrpc/connect";

type HistoryItem = {
  id: number;
  game: string;
  choice: string;
  amount: number;
  result: string;
  payout: number;
  balanceAfter: number;
  createdAt: string;
};

function errMessage(e: unknown): string {
  return ConnectError.from(e).rawMessage || "Terjadi kesalahan";
}

export default function Judol() {
  const navigate = useNavigate();
  const [choice, setChoice] = useState<"gambar" | "angka">("gambar");
  const [amount, setAmount] = useState("100");
  const [balance, setBalance] = useState<number | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [loading, setLoading] = useState(false);

  const token =
    localStorage.getItem("pkl_token") || sessionStorage.getItem("pkl_token");

  // Ambil saldo + riwayat sekaligus (dipakai saat muat awal & setelah taruhan).
  const fetchData = async () => {
    const [bal, h] = await Promise.all([
      userClient.getBalance({}),
      userClient.getHistory({}),
    ]);
    return {
      balance: Number(bal.balance),
      bets: h.bets.map((b) => ({
        id: Number(b.id),
        game: b.game,
        choice: b.choice,
        amount: Number(b.amount),
        result: b.result,
        payout: Number(b.payout),
        balanceAfter: Number(b.balanceAfter),
        createdAt: b.createdAt,
      })),
    };
  };

  // Muat data awal. setState sengaja di dalam callback .then, bukan di body effect.
  useEffect(() => {
    if (!token) {
      navigate("/login");
      return;
    }
    let cancelled = false;
    fetchData()
      .then((d) => {
        if (cancelled) return;
        setBalance(d.balance);
        setHistory(d.bets);
      })
      .catch((e) => {
        if (cancelled) return;
        toaster.create({
          title: "Gagal memuat data",
          description: errMessage(e),
          type: "error",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [navigate, token]);

  const placeBet = async () => {
    const nominal = Number(amount);
    if (!Number.isFinite(nominal) || nominal < 10) {
      toaster.create({
        title: "Taruhan tidak valid",
        description: "Minimal taruhan 10 poin.",
        type: "error",
      });
      return;
    }

    setLoading(true);
    try {
      const res = await userClient.placeBet({
        game: "coinflip",
        choice,
        amount: BigInt(nominal),
      });
      setBalance(Number(res.balance));
      toaster.create({
        title: res.result === "menang" ? "Menang 🎉" : "Kalah",
        description:
          res.result === "menang"
            ? `Kamu dapat 1.9x lipat: +${Number(res.payout)}`
            : `Kamu kehilangan ${-Number(res.payout)}`,
        type: res.result === "menang" ? "success" : "error",
      });
      fetchData()
        .then((d) => {
          setBalance(d.balance);
          setHistory(d.bets);
        })
        .catch(() => {});
    } catch (e) {
      toaster.create({
        title: "Taruhan gagal",
        description: errMessage(e),
        type: "error",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Layout>
      <VStack gap="6" align="stretch" mt="6">
        <Card.Root>
          <Card.Header>
            <Card.Title>Judol — Coin Flip</Card.Title>
            <Card.Description>
              Pilih gambar atau angka. Menang dapat 1.9x lipat dari taruhan.
              Minimal taruhan 10 poin.
            </Card.Description>
          </Card.Header>
          <Card.Body>
            <Stack gap="4">
              <Text>
                Saldo:{" "}
                <strong>{balance === null ? "…" : balance.toLocaleString("id-ID")}</strong>
              </Text>

              <Field.Root>
                <Field.Label>Pilihan</Field.Label>
                <HStack gap="3">
                  <Button
                    onClick={() => setChoice("gambar")}
                    variant={choice === "gambar" ? "solid" : "outline"}
                  >
                    🪙 Gambar
                  </Button>
                  <Button
                    onClick={() => setChoice("angka")}
                    variant={choice === "angka" ? "solid" : "outline"}
                  >
                   🔢 Angka
                  </Button>
                </HStack>
              </Field.Root>

              <Field.Root>
                <Field.Label>Nominal Taruhan</Field.Label>
                <Stack gap="2">
                  <Input
                    type="number"
                    min={10}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                  <HStack gap="2">
                    {[100, 300, 500, 1000].map((v) => (
                      <Button
                        key={v}
                        size="sm"
                        variant={Number(amount) === v ? "solid" : "outline"}
                        onClick={() => setAmount(String(v))}
                      >
                        {v}
                      </Button>
                    ))}
                  </HStack>
                </Stack>
              </Field.Root>

              <Button
                colorPalette="teal"
                loading={loading}
                onClick={placeBet}
                disabled={!token}
              >
                Pasang Taruhan
              </Button>
            </Stack>
          </Card.Body>
        </Card.Root>

        <Card.Root>
          <Card.Header>
            <Card.Title>Riwayat Taruhan</Card.Title>
          </Card.Header>
          <Card.Body>
            {history.length === 0 ? (
              <Text color="gray.500">Belum ada taruhan.</Text>
            ) : (
              <Stack gap="2">
                {history.map((h) => (
                  <HStack
                    key={h.id}
                    justify="space-between"
                    borderBottomWidth="1px"
                    py="2"
                  >
                    <Text>
                      {h.choice === "gambar" ? "🪙" : "🔢"} {h.choice} ·{" "}
                      {h.amount.toLocaleString("id-ID")}
                    </Text>
                    <Text
                      color={h.result === "menang" ? "green.500" : "red.500"}
                      fontWeight="bold"
                    >
                      {h.result === "menang" ? "+" : ""}
                      {h.payout.toLocaleString("id-ID")}
                    </Text>
                  </HStack>
                ))}
              </Stack>
            )}
          </Card.Body>
        </Card.Root>
      </VStack>
    </Layout>
  );
}
